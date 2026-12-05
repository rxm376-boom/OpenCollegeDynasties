# College Dynasties design system

This file is the only source of truth for how the game looks and reads. Read it before touching
any screen, stylesheet or component, and follow it.

- It holds design rules only. How the game behaves (what the staff, the office and the calendar
  do) is in `docs/GAME_RULES.md`. When and why a rule was decided is in
  `docs/DESIGN_DECISIONS.md`. This file carries no names and no dates.
  Checked by: `the design system holds rules, not history: no names or dates in it`.
- Each rule names the test that fails when it is broken.
- If a screen needs something this file doesn't have, add it to the system (a token, a shared
  component, a registered control) and to this file in the same change. Never make a one-off.
- Every rule applies to every mode: athletic director, commissioner, football, basketball,
  offline, online leagues and quick play.

This is the core: what holds on every screen. Each area's detail has its own file. Read the
core every time, and an area's file before touching it:

| Before touching | Read |
| --- | --- |
| The main menu, sidebar, Back, advancing, to-dos, inviting | `docs/design/navigation.md` |
| Any table, list or filter bar | `docs/design/tables.md` |
| A form, a row of fields, a filter or a choice | `docs/design/forms.md` |
| Anything that names, picks or rates a school or a sport | `docs/design/schools-and-sports.md` |
| A vote card, a ballot, anything the office sends to members | `docs/design/votes.md` |
| A full-screen moment, a graphic or a bracket | `docs/design/big-moments.md` |
| Home's stage or the Calendar | `docs/design/home-and-calendar.md` |
| League rules, a school tree, rivalries, headlines, setup | `docs/design/boards.md` |
| A basketball game played live: its court, HUD, sheets and touch | `docs/design/live-game.md` |
| A game played live: its field, HUD and phone pad | `docs/design/live-play.md` |

## Principles

1. **Game feel, not a web page.** No expanders, no underlined tabs, no checkboxes, no sliders.
   Big choices are game pieces; big results are full-screen moments.
2. **Same place every time.** Every screen opens with the one `PageFrame` and every graphic
   follows the one order, so a player's eye is trained once.
3. **Each fact once.** If one place shows it, no other place on the screen repeats it.
4. **One button per intent.** Two buttons never do the same thing.
5. **Use the system's piece for the job.** A school choice is the school picker, a task is a
   `Sheet`, a yes-or-no is `askConfirm`, a card's facts are a `Readout`, a list to compare is the
   dense table. Never hand-build one.
6. **Structure, not prose.** Facts are rows, tables, chips and marks. No paragraph explains how
   something works.
7. **One grid.** Cards, buttons and text in an area share the same left and right edges. Nothing
   floats in a corner with empty space around it.
8. **Options appear after the choice that needs them.** Setup that isn't needed right now goes in
   a `Sheet` behind one button.
9. **Both sports are one system.** The same screen has the same tabs, tables, words and graphics
   in football and basketball.
10. **Everything reads.** At 390px and 1440px, on every school's colors.

## Foundations

The platform uses one dark palette from `components/dynasty/styles/tokens.css`.

### Color

- **Surfaces**: `--bg` (the page), `--surface` (a card), `--surface-raised`, `--surface-sunken`
  (set-in tiles, label cells), `--surface-strong`, `--surface-inverse` (table headers, picked
  fills), `--scrim` (behind a sheet).
- **Text**: `--text`, `--text-muted`, `--text-on-inverse`, `--text-on-inverse-muted`,
  `--text-on-color`.
- **Lines**: `--border`, `--border-control` (a control's edge), `--focus`.
- **Meaning**: `--positive`, `--negative`, `--warning`, each with a `-soft` fill. They mark data
  meaning only, never decoration. `--star` is recruiting stars.
- **Grades**: `--grade-a` to `--grade-f`. A, B and C are filled, D and F outlined, so a grade
  reads without color.
- **Heat**: `--heat-blaze`, `--heat-hot`, `--heat-cold` color a `HeatStatus`.
- **Sports**: `--sport-football`, `--sport-mbb`, `--sport-school`, each with `-soft`, and
  `-on-inverse` for a mark on a picked fill.
- **The game's own**: `--brand-ink` (the main menu's charcoal), `--trophy`, `--trophy-deep`,
  `--shade`, `--glare`, `--play-pass`.
- **School colors** are set per element by `schoolStyle`:
  - `--school-primary` is for surfaces the school owns: cards, banners, the matchup.
  - `--school-accent` and `--school-accent-ink` are for a school color drawn on the page itself
    (a main button, the selected tab, a title word). The theme picks the school's color that
    stands out from the page (`accentOn`), so a navy school stays visible in dark mode.
  - Text on school colors goes through `readableInk`.
  - `--backdrop-mix` is how much of the school's color the screen backdrop carries.
- Commissioner screens and crests use the managed conference’s saved color or a stable default
  from its ID. For controls, adjust the same hue until it reads on the current theme.
  Checked by: `commissioner colors follow the managed conference across sports and membership changes`.
- No raw hex, rgb or hsl in a stylesheet. The TV broadcast (`broadcast/broadcast.css`) keeps its
  own fixed look; anywhere else a single line may carry `/* token-exempt */` for that same reason.
  Checked by: `game stylesheets take every color from tokens.css`.
- Every token used is defined.
  Checked by: `every token used in game stylesheets is defined`.
- **Contrast.** Text is at least 4.5:1 against what it sits on (3:1 for large display type), on
  every surface and on the school backdrop of every school. Grades keep their
  ink on their badge.
  Checked by: `text reads on every surface`.
  Checked by: `every letter grade reads on its badge`.
  Checked by: `text reads on the stage of every school`.
  Checked by: `the code's page and card colors are the tokens'`.
  Walk the screens with `node scripts/contrast-audit.cjs` (needs `pnpm dev`): every
  text and button, and every tab.

### Type

- Two faces: `--font-display` (condensed caps) for headings, labels, numbers, buttons and every
  table row, and `--font-ui` for everything else.
- This is a game, so text follows game guidance (Xbox Accessibility Guideline 101 for PC games),
  not website norms. The floor is `--text-small` and nothing is ever smaller, labels and captions
  included. Small text is told apart by caps, weight and color, never by a smaller size.

  | Token               | Desktop | Phone |
  | ------------------- | ------- | ----- |
  | `--text-small`      | 18      | 16    |
  | `--text-body`       | 20      | 17    |
  | `--text-heading`    | 22      | 19    |
  | `--text-title`      | 28      | 22    |
  | `--text-headline`   | 34      | 26    |
  | `--text-display`    | 42      | 32    |
  | `--text-display-xl` | 56      | 46    |
  | `--text-hero`       | 80      | 64    |

- Responsive heroes may use `clamp()`, starting no lower than `--text-small`. A size in `em`
  under 1 is wrapped in `max(var(--text-small), …)`. Text inside art (a portrait's jersey number,
  play-card diagrams) is part of the picture.
  Checked by: `no text is smaller than the game floor`.
- Words never break in the middle. Text wraps between words. No stylesheet uses
  `overflow-wrap: anywhere` or `word-break: break-all`; a long name that can't fit uses
  `overflow-wrap: break-word`.
  Checked by: `words never break in the middle`.

### Spacing and corners

- **Spacing**: `--space-half` 2, `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16,
  `--space-5` 20, `--space-6` 24, `--space-8` 32, `--space-10` 40, `--space-14` 56. Padding,
  margins and gaps use these. Past 56px a value is a layout clearance (a sidebar's width, a
  docked bar).
- **Rhythm**: `--section-gap` between stacked sections, `--card-pad` inside a card.
- **Corners**: `--radius-sm` 4, `--radius-md` 8, `--radius-lg` 12, `--radius-xl` 16,
  `--radius-pill`. Circles use `50%`.
  Checked by: `type sizes, spacing and corner rounding come from tokens.css`.

### Depth and layers

- **The stage and its plates.** Inside a dynasty, every screen stands on a dark stage in the
  school's colors (or the conference's for a commissioner). PageFrame defines the stage, and
  charcoal cards, tables, sheets and resource strips sit on it. Use distinct fills and borders
  to establish depth.

- A plate on the stage is lit from above: a sheen of `--glare` fading down its first rows and a
  bright top edge, with `--radius-sm` corners (`depth.css`). The featured plate, the picked row's
  panel, carries a hatched spine down its left edge.
- Depth comes from `styles/depth.css`, never per screen. There are four levels:

  | Level    | Token                         | Used for                                  |
  | -------- | ----------------------------- | ----------------------------------------- |
  | Set in   | `--elev-well` or sunken fill  | tables, readout label cells, row lists    |
  | Card     | `--elev-1`                    | every section card                        |
  | Featured | `--elev-2`                    | the one thing to act on                   |
  | Floating | `--elev-3`, `--shadow-dialog` | bars, sheets, menus, the `NoticeCard`     |

- Floating surfaces are frosted where the browser can blur: `--glass`, `--glass-line`,
  `--glass-blur`. `--shadow-popover` is a small menu's shadow.
- In dark mode a shadow barely shows, so a level must also differ by its fill
  (`--surface-sunken`, `--surface`, `--surface-raised`). Never rely on the shadow alone.
- Anything drawn as a card (solid edge, rounded corners, a fill) sits on a `--surface-*` fill
  with a `--border` edge.
  Checked by: `cards and rows use the system surfaces and lines`.
- A card looks like a card everywhere, a sheet included. My Universes is the reference: a rounded
  card with depth, set-in rows, the action full size on the right. A stylesheet may move a card,
  never strip its corners, fill, edge, lift or padding.
  Checked by: `cards keep their card look: no stylesheet flattens one`.
- Layers that cover the screen take their `z-index` from `--layer-sticky` 20, `--layer-nav` 40,
  `--layer-overlay` 100, `--layer-dialog` 110, `--layer-toast` 120, `--layer-showcase` 130.

### Motion

- Screen motion uses the tokens:

  | Token             | Value | Used for                                |
  | ----------------- | ----- | --------------------------------------- |
  | `--motion-fast`   | 120ms | hover, press, a control changing state  |
  | `--motion-base`   | 200ms | a card or row changing, a menu opening  |
  | `--motion-screen` | 260ms | a screen or a sheet sliding in          |
  | `--motion-slow`   | 520ms | an entrance inside a big moment         |

  `--ease-out` is the default curve. `--ease-spring` is for a piece landing (a stamp, a badge, a
  picked card).
- Big moments and the title screen choreograph their own sequences in their own stylesheets
  (`showcase.css`, `game-skin.css`). A new screen never writes a
  raw duration.
- Entrances slide; they never hide content. A screen's slide-in leaves no transform behind.
  Checked by: `screens slide in without leaving a transform that would trap full-screen sheets`.
- A counted number lands on the real one. Scores and records that count up use `CountUp`, a CSS
  animation timed by the clock, never a number stepped by animation frames. Money doesn't count;
  it shows its value.
  Checked by: `a counted number shows the real value without animation frames`.
- Every animation has a `prefers-reduced-motion: reduce` rule that shows its end state at once.

### Breakpoints

The game is checked at 390px and 1440px. A layout changes at four widths and no others:

| Width            | What changes                                                                |
| ---------------- | --------------------------------------------------------------------------- |
| 600px and under  | Phone type sizes. A `Readout` box under 600px keeps one pair a row.          |
| 760px and under  | The phone shell: the sidebar gives way to the docked tab bar, grids stack, `desktop-only` hides and `mobile-only` shows. |
| 1100px and under | Side-by-side panels stack: `ListDetail` opens its panel as a sheet, the sidebar narrows. |
| 1500px and over  | The wide desktop: the header centers on the content and boards gain a column. |

- Write `max-width: 600px`, `max-width: 760px`, `max-width: 1100px` (or their `min-width`
  partners 761px and 1101px) or `min-width: 1500px`. No other width is used.
- A component that lives in boxes of different widths (a `Readout`, a moment's card) uses a
  container query on its own box, not the screen.
- Big moments scale up on large screens in tiers set once in `showcase.css` (`--moment-zoom`).
  Nothing else has large-screen tiers.
- Controls grow on touch with `pointer: coarse`, never with a width.
  Checked by: `layouts change only at the system widths`.

### Touch and keyboard

- **Touch targets.** Under `pointer: coarse` every button, field, select and toggle is at least
  `--target` (44px) tall; `--control-height` does this itself. An inline link (`.text-link`, a
  name, a school name) is at least `--target-min` (24px) everywhere.
- **Controls** take their size from `--control-height` (40), `--control-height-sm` (32),
  `--control-pad`, `--control-font`, `--control-weight` and `--control-radius`.
- **Focus.** Every button, link, field and select shows the `--focus` outline (2px, 3px off the
  control) when reached by keyboard. No stylesheet removes an outline without drawing a clearer
  one.
- **Sheets and confirms** take focus when they open, keep Tab inside, close on Escape and hand
  focus back to what opened them. `overlay.tsx` does this; a hand-built layer would not.
- **Names.** An icon-only button carries an `aria-label`. A decorative icon is
  `aria-hidden`. A phone's one-character row mark keeps the full label as its accessible name.

### Markup

- Markup carries data, not looks. `style={{…}}` may set a measured value (a position, a school
  color or a CSS variable), never spacing, type or a fixed color. Raw colors in markup are only
  for drawn illustrations (portraits, the play diagram).
  Checked by: `inline styles carry data, never looks`.

## The page

### PageFrame

Every screen opens with `PageFrame` (`page-frame.tsx`) and stacks `.panel` cards under it.

- `title`: the screen's name, the same word as the navigation (Home, Team, Recruiting, School,
  World; Office, Members, Support, Conference, National for a commissioner; the menu tile's name
  off the main menu). A named thing (a league, a universe) may be the title. Never a slogan.
- `detail`: one short line of context under it (a season, a class year, a pace). Optional.
- `tabs`: the screen's level-1 `Tabs`, in the second row.
- `actions`: the screen's own buttons, at the right end of the tabs row.
- Inside a dynasty the frame adds the school's logo (the conference's for a commissioner) on the
  left and the `ResourceStrip` on the right, from `FrameContext` in `app.tsx`. Main-menu screens
  have neither.
  Checked by: `every screen opens with the one PageFrame, named like its place in the navigation`.
- The `ResourceStrip` holds the Player Budget and nothing else, in both sports: no roster counts
  and no dates (the side panel has the date). A fact in the strip shows nowhere else at the top
  of a screen.
  Checked by: `the top right holds only the budget, and no single button takes a row of its own`.
- Every dynasty screen stands on the school's stage (`page-frame.css`): `--school-stage`, the
  school's color darkened toward `--shade` until the dark palette's text reads on it everywhere
  (`stageOn` in `school-colors.ts`), lit from the top left, two beams of light across it, the
  menu tiles' slanted stripes, a vignette at the edges, and the school's mark huge and dim behind
  the page title (`.stage-mark`). It fills the whole screen at every scroll position. A
  commissioner's stands on the conference's. The main menu, its tiles and its title stadium wear
  the game's own charcoal and gold, the same for every player.
  Checked by: `the main menu looks the same for everyone: school colors only inside a dynasty`.

### Navigation

- Inside a dynasty the left panel leads with Home; on a phone it is the docked tab bar. The
  header logo and the sidebar's Main Menu button are the only ways out. No screen carries a
  "Main menu", "Done" or back link of its own.
- Every main-menu screen opens with `BackButton` as its first row at the left edge, above its
  `PageFrame`. No screen hand-builds one.
- A to-do opens the place the player can act. Status is a mark, not a sentence.

Full rules and checks: `docs/design/navigation.md`.

### Tabs

Section switching uses `Tabs` (`tabs.tsx`), with `TabPanels` (`ui.tsx`) for the panels:

- Level 1: a slanted plate in the school's color. A screen's sections.
- Level 2: a segmented switch. Pages within a section.
- Level 3: round chips. Rounds, years, regions.

Never underlined. Rows scroll sideways on a phone; on desktop level 1 wraps to a second row
rather than hide a section.
Checked by: `tabs look like a game, and each level looks different`.

## Components

The shared pieces. Reuse them; never hand-build one.

| Piece | File | Use it for |
| --- | --- | --- |
| `PageFrame`, `ResourceStrip` | `page-frame.tsx` | the header of every screen |
| `Tabs`, `TabPanels` | `tabs.tsx`, `ui.tsx` | switching sections |
| `Section`, `SectionHeading` | `ui.tsx` | a card with its header |
| `PanelActions` | `ui.tsx` | buttons from content that doesn't own its card |
| `Readout`, `ReadoutRow` | `ui.tsx` | a card's facts |
| `Change` | `ui.tsx` | a value a choice changes, now → after, inside a Readout |
| `Facts` | `ui.tsx` | a row's short facts |
| `StatusFlag` | `ui.tsx` | a standing status beside a thing |
| `Pips` | `ui.tsx` | a built level, never “x of y” |
| `HeatStatus` | `ui.tsx` | how hot a rivalry is |
| `Field`, `Select`, `Stepper`, `Toggle`, `FileButton` | `ui.tsx` | form controls |
| `Chip`, `Segmented`, `ChoiceGroup`, `PickCard` | `ui.tsx` | choices |
| `RecruitFilters` | `ui.tsx` | the recruiting filter bar |
| `BackButton` | `ui.tsx` | Back on a main-menu screen |
| `SortHeader`, `SchoolCell`, `ConferenceCell`, `ResultCell`, `ContractCell`, `StarsCell`, `RowAction`, `DensityToggle` | `dense-table.tsx` | the dense table |
| `ListDetail` | `list-detail.tsx` | a table with the picked row's panel |
| `Sheet`, `askConfirm` (`Confirm`, `ConfirmHost`), `Notice`, `NoticeCard` | `overlay.tsx` | every layer over a screen |
| `SchoolPicker`, `SchoolField`, `SchoolHero`, `SchoolRows` | `school-picker.tsx` | choosing and showing a school |
| `SchoolCard`, `RosterTable` | `school-card.tsx` | the full school card |
| `SchoolLogo`, `SchoolName`, `SchoolList` | `school-logo.tsx` | naming a school |
| `SportIcon`, `SportName` | `sport-icon.tsx` | naming a sport |
| `SportHead`, `SportRatingCards`, `SportGradeChip` | `sport-grade.tsx` | a column per sport, and a program's strength |
| `Grade` | `app-parts.tsx` | letter grades |
| `ProfileHero`, `ProfileMark` | `player-profile.tsx` | player/coach profiles |
| `PlayerStudio`, `PlayerPreview` | `player-studio.tsx`, `player-preview.tsx` | player editing |
| `BallotButton` | `ballot.tsx` | anything the office sends to a vote |
| `RulesBoard` | `league-rules.tsx` | league rules |
| `TreeBoard` | `school-tree.tsx` | every school tree |
| `VenueBoard`, `CampusPicture` | `venue-board.tsx` | venues; a 3D campus |
| `BracketBoard`, `SimToRound` | `bracket-board.tsx` | every bracket |
| `PlayArt`, `CallArt`, `MatchupArt`, `CallSheet`, `UnitSheet` | `play-art.tsx`, `call-sheet.tsx` | drawn plays; the call sheet; a special teams unit's sheet |
| `ScoreBug`, `ReceiverIcons`, `EdgeMarkers`, `KickMeter`, `PlayerCard`, `DriveSummary`, `FlagCall`, `ShotTitle`, `WaitOn` | `live/live-hud.tsx` | live field HUD |
| `OnlineMatch` | `live/online-match.tsx` | a game against another person |
| `TouchPad`, `LiveViewport`, `TouchStick`, `LiveFpsReadout` | `live/` | live viewport |
| `PlayButton` | `play-live.tsx` | a school's own football game |
| `MenuTile` | `menu-tile.tsx` | main-menu choices |
| `GraphicStage`, `GraphicEyebrow`, `GraphicTitle`, `GraphicHeroStat`, `GraphicLine`, `GraphicBadges`, `GraphicList`, `GraphicActions` | `graphic.tsx` | big-moment graphics |
| `Scorebug`, `CourtPlayFeedback`, `ShotMeter`, `CourtControlGuide`, `InboundCount`, `PlayerMarker`, `CallMenu`, `ShowCaption`, `TimeoutSheet`, `SubsStrip`, `PauseMenu`, `PauseSettingsPanel`, `PauseSheet`, `BreakMoment`, `TouchControls` | `live/` | a live game |
| `QuickRosterBoard`, `PauseLineup`, `PlayerSpotlight`, `GameBoxScore`, `GameTimeout`, `LiveScoreStrip`, `LivePostgame` | `live/` | lineups, substitutions, box scores, timeouts, and live finals in both sports |

Styles: `styles/controls.css` (buttons, fields, chips, toggles, choice cards, sections),
`styles/depth.css` (levels), `styles/dense-tables.css` (the table look).
Checked by: `the design system lists every shared component`.

### Sections and cards

- A group of controls or facts sits in a `Section` (a card with a `SectionHeading`). No control
  and no `Readout` floats on the page without one.
- A card's first heading is set in the school's accent color with a rule under it,
  automatically. No bar or line sits beside a header.
  Checked by: `headers carry no bar beside them`.
- A card reads top to bottom: its header, then its content as a `Readout`, a table or a list.
  Never a card of same-size text lines split by hairlines, and never three stacked lines of
  plain text.
  Checked by: `cards show their detail as a Readout, never a stack of plain text lines`.
- Lists inside a card (`.service-list`, `.plain-list`, `.hoops-plain`) draw as set-in tiles.
- A player's own card (a player in a roster, a coach's rated record in Quick Game) is the one
  `ProfileHero`: a charcoal hero plate lit in the school's color with two slanted stripes at its
  right end; the player's portrait cut out of its square (`cutout`), standing on the plate's
  bottom edge with his head clear above its top; eyebrow and name beside him, the big numbers
  on its right as `ProfileMark`s, then one `Readout` strip of facts with the card's own buttons
  (`actions`) at its right end. On a narrow card the facts stack as one aligned column.

### Readout

A card's facts are a `Readout` (`ui.tsx`). This is its one definition.

- **The look.** The game table turned on its side: a raised plate (`--elev-1`) with rounded
  corners, each label in a sunken cell (display face, uppercase, muted; never a black fill) with
  the school's color on its edge, each value big in the display face beside it, rows ruled off.
  Values are never striped or shaded like a label.
  Checked in a browser by `a fact table is never plain: every readout wears the tables' game look`.
- **The only fact list.** Every label-and-value list is a `Readout` (`Facts` in a list row).
  Checked by: `every fact list is the shared Readout: no screen hand-builds a <dl>`.
- **A preview** is a `Readout` of `Change` values (now → after), with no heading of its own.
- **Alignment.** Every label starts at one edge and every value at the next, right after the
  longest label. A note sits under its value, never under the label.
  Checked in a browser by `a readout lines its values up in one column, right after the longest label`.
- **Two pairs a row** wherever its box is 600px or wider, split by a rule, each pair's values
  lined up after its own labels. A narrower box (a phone, a sheet, a side panel) keeps one pair a
  row. This is the component's own layout: there is no switch to turn it off, no hand-built
  readout and no stylesheet that restacks one.
  Checked by: `a short fact never takes a whole row: a wide readout pairs its facts up`.
- **No lead stat.** Every fact is a row like the others. No number is pulled out and set big
  above them.
- **No stat tiles.** Never a label over a value in a box of its own, in a row of more boxes: no
  `.metric`, no stat-tile grids, no hand-built label-over-value boxes.
  Checked by: `numbers read as lines or sit in the hero, never as single stat tiles`.
- **No sliders, no bars.** Data reads as numbers, never a bar, progress fill or slider track.
  Exceptions: the `RatingDial` ring (`docs/design/schools-and-sports.md`), `Pips` for a
  built level, the kick gauge (`docs/design/live-play.md`) and the `ShotMeter`, which times a
  release and shows no data.
  Checked by: `the game has no sliders and draws no data as bars`.
- **Short facts in a row** are `Facts` (`ui.tsx`): each fact its own piece, the label muted and
  the value bold. A list is never joined with "·" or run together with commas: schools are a
  `SchoolList`, anything else `Facts`. A choice card lists what it brings one item per line.
  Checked by: `no text blobs: a card never runs three or more facts together in one line of text`.
- **A status** is a `StatusFlag`; how hot a rivalry is, a `HeatStatus` (`docs/design/boards.md`).

### Tables

- Every table is the dense table (`<div className="table-wrap dense-table">`) in its one game
  look. No other stylesheet repaints a table header.
- Numbers sit in `num` cells; a gain is `up`, a loss `down`. On a phone the table keeps the
  columns that answer its question and drops the rest (`col-wide`).
- A table sorts from its headings (`useSort`), never from a `<select>` beside it.
- A school, conference or result in a cell is `SchoolCell`, `ConferenceCell` or `ResultCell`.
- A row's buttons sit in its last cell as `RowAction`s and never cover its data. A decision on
  a row is made in the row.
- A row with more to say opens in `ListDetail`.
- Only recruiting lists carry search and filters (and a venue's picture).

Full rules and checks: `docs/design/tables.md`.

### Buttons

- There are two buttons: `.primary` (solid, the one main action of an area) and the plain
  `<button>` (secondary). Both are full size. They take three modifiers: `.danger` for an action
  that can't be undone, `.small` for the dense size in tables and toolbars, and `.text-link` for
  a quiet action inside a sentence or a list row only. There is no other variant.
- On a colored stage (big-moment banners, the Home matchup, the showcase) the same two buttons
  are drawn for the school's colors by `controls.css`: `.primary` solid light, the plain one dark
  glass. Put them in the banner's actions bar or a `.home-hero-actions` row. A button on a
  school's colors never turns those colors when hovered; it lifts instead.
  Checked by: `buttons on school colors keep their own look in every state`.
- Never a pill-shaped action button, an outlined link-button with an arrow, or a `.text-link`
  dressed up with a background, border or ring. Pills belong only to chips, segmented switches
  and tab chips.
  Checked by: `buttons are buttons: no pills, outlines or arrow links`.
- Only `controls.css` sizes buttons. A custom control (menu row, picker card, seat) is registered
  in its `:not(...)` list.
  Checked by: `only controls.css sizes action buttons`.
- **Actions sit on the right.** The button that ends a card, sheet or form is right-aligned
  (`controls.css` does it for a last-child button or `.action-row`).
- **A single button never takes a row of its own.** A card's button sits in its header
  (`Section` `actions`), a field's button ends its `.field-row`, and a page's button sits in the
  page header beside the tabs. Content that doesn't own its card writes its buttons in
  `PanelActions`: they render in the Section's header, the detail panel's heading row or the
  sheet's footer, whichever holds the content (a form's submit button takes `form=` the form's
  id). The one row a lone button may fill is a sheet's footer.
  Checked by: `a single button never takes a row of its own`.
- A button that buys names its price ("Unlock for $3.8M").

### Fields and choices

- A label over its control is a `Field`. Fields side by side are a `.field-row` ending in its
  action; there are no hand-built rows of controls.
- A number set within limits is a `Stepper`, a list of options a `Select`, a file a
  `FileButton`. Nothing is set by dragging.
- On and off is a `Toggle`, a filter or multi-pick a `Chip`, two to four views a `Segmented`.
  No checkboxes and no click-to-expand blocks.
- Each choice on a form is its own `ChoiceGroup`. A pick from a grid of real things is a
  `PickCard`. A picked card or chip is a filled card with a check.
- Labels are Title Case.

Full rules and checks: `docs/design/forms.md`.

## Telling the player something

There are no notice rows. Nothing tells the player something with a colored line of text across
a screen, a card or a form: no error banner, no red sentence under a button, no hand-built toast
or status pill. There is one piece for each case, all from `overlay.tsx` and `ui.tsx`:

| What happened | Piece |
| --- | --- |
| A task or a choice that needs room | `Sheet` |
| A yes-or-no before something that can't be undone | `askConfirm` |
| An action that couldn't happen | `Notice`: a mark, a title, the one sentence that says why, and OK |
| The player's own action went through ("Dynasty renamed") | `NoticeCard`: slides in above the bottom edge and leaves on its own. It is the only thing that does. |
| A standing problem on a form (a save that isn't allowed yet) | `StatusFlag` beside it |
| A result that matters (a vote, a signing, a title) | a big moment |

Checked by: `no notice rows: errors and results open a Notice or a moment, never a line of text`.

- **Sheet**: title, close, scrolling content, an `actions` footer. A sheet about one school puts
  its logo before the title (`mark`). Its head names it, and nothing inside repeats that title: a
  shared panel shown in a sheet takes `bare` and drops its own heading.
  Checked by: `a sheet never repeats its own title inside`.
- **askConfirm**: one sentence and two full-size buttons. Never the browser's `confirm` or
  `alert`. Money the choice turns on (a price, what is left, what comes back) goes in its `facts`,
  drawn as a `Readout`, never in the sentence.
  Checked by: `a confirmation that spends or returns money shows the amounts in a Readout`.
- Only big moments draw their own full-screen layer.
  Checked by: `dialogs come from overlay.tsx`.

## States

Every control and every list has these states, and they look the same everywhere.

- **Hover**: a button takes the sunken fill; on a school's colors it lifts. A table row lights in
  the school's color.
- **Focus**: the `--focus` outline (see Touch and keyboard).
- **Picked**: the filled card with a check; a picked table row carries its marker.
- **Disabled**: the control at 40% with a not-allowed cursor, from `controls.css`. Disable a
  control the player can use once something else is done (a price they can't yet afford shows in
  red beside it). When the player can never take the action here, show no control at all, never
  a disabled one.
- **Locked**: a `PickCard` or tree option that isn't open yet shows a lock and the one thing that
  opens it.
- **Empty**: `.empty-state` (a set-in dashed box), naming what is missing in six words or fewer
  ("No checkpoints yet."). It never explains how to fill it, and no screen styles an empty line
  of its own.
  Checked by: `an empty list says so in the shared empty state`.
- **Loading**: opening a dynasty is the `LoadingStage` moment in the school's colors. Any other
  wait is a `.spinner` with a few words saying what is happening (`role="status"`), in the place
  the result will appear. No skeleton screens.
- **Failed**: a `Notice`. Never a line of text in the form.
- **Short of funds**: the price turns `--negative`; the buying button stays where it is.

## Schools, sports, votes and big moments

Each has its own file. What every screen needs to know:

- A school shows its logo first (`SchoolLogo`, `SchoolName`, `SchoolList`). There is one
  school picker (`school-picker.tsx`); never a `<select>` of schools.
- A sport shows its mark (`SportIcon`, `SportName`) wherever more than one sport can show.
- A letter grade is the `Grade` badge, the same width whatever its letter.
- Titles, recaps, signing days, votes and championships are full-screen moments built only from
  `graphic.tsx`, always in one order: eyebrow, title, hero, line, badges, lists, actions. A
  moment fits the screen and shows nothing but the moment.

Read `docs/design/schools-and-sports.md`, `docs/design/votes.md` and
`docs/design/big-moments.md` before touching them.

## Copy and words

- **Minimal copy.** A line of text is one short sentence. No filler lines that restate the
  screen, no technical words, no paragraph explaining how a system works.
  Checked by: `copy is short: no paragraph of explanation on a screen`.
- **No hint lines.** A line of fixed text with no data in it ships only when it earns its place:
  a warning before something can't be undone, a status the player must act on, a unit under a
  number, or the line under a switch or a choice that says what it does. A section's `help` line
  and a confirm sheet's notes count the same. The check keeps the list of lines that earned it;
  add one there in the same change only when it truly does, never a line explaining how
  something works.
  Checked by: `no hint lines: a line of fixed copy shows only when it earns its place`.
- A line with values in it is no exception when six or more words of fixed text surround the
  values, and neither is copy picked by a condition.
  Checked by: `no hint lines with values in them: a line that explains a system is still a hint`.
  Checked by: `no hint lines inside expressions: a written sentence picked by a condition is still a hint`.
- **Every line belongs to this screen.** Read each line and ask whether the player needs it here,
  now. Never label what the player already knows ("Your School" over their own school card).
  Never explain what the layout already shows ("Pick a school from the list below").
- **One phrase, one string.** A phrase with a name or number in it is written as one template
  string, `` {`No ${league} draft yet.`} ``, never as text around `{league}`. React renders that
  as separate text nodes, and words run together for anything reading the page node by node.
  Checked by: `every phrase with a name or number in it is one string`.
- **Title Case** for labels, buttons, tabs and headings.
- **Money.** An offer's amount (the player's, a rival's known bid, what would pass the leader) is
  `exactMoney` ($1,550,000), never rounded, and so is what an offer is checked against: the room
  left for it (Left for This Offer, in both sports) and the open offers it adds to. Rounded
  amounts that add up on screen must add up in the check. Other money may be compact. The two
  pools are always named Player Budget and School Funds; no screen calls either a "budget",
  "reserve" or anything else.
  Checked by: `what an offer is checked against shows in exact dollars, in both sports`.
- **No engine words or rating points.** No rating points, ± spreads, certainty, specialty or
  tendency labels, or internal trait names (development reads Normal, Fast, Very Fast, Fastest).
  Ratings are letter grades. A line a player would have to decode doesn't ship.
  Checked by: `a player card shows no rating points and no trait jargon`.
- **A weight is a word.** How much something matters to a player (his preferences) reads as a
  level (Top Priority, High, Medium, Low), most important first, never a bare number with no
  scale.
  Checked by: `what matters to a player reads as words, never bare numbers`.
- **Shared words in both sports.** A player's year is his `Class` (`Fr`, `So`, `Jr`, `Sr`, `Gr`,
  with `RS` when he redshirted, from `lib/dynasty/classes.ts`), never a number. Ratings are
  `Ability` and `Potential`; a rank column is `#`; height and weight are separate `Ht` and `Wt`
  columns; pay is a `Contract`; recruiting stars are `Stars` and show only in recruiting. Tabs
  about the player's own things say Your, never My. Basketball is never "Men's".
- **The same tabs in the same places** in both sports (`docs/design/navigation.md`).

## Checking your work

1. `pnpm test tests/design-tokens.test.cjs tests/design-components.test.cjs tests/design-contrast.test.cjs tests/design-layout.test.cjs tests/design-text.test.cjs`
   These are in `pnpm check`, which runs before every merge.
2. Screenshots at 390px and 1440px, light and dark, of the real screen. Walk it as a player, and
   open every sheet you touched.
3. Review the screenshots against Principles, States and Copy and words, rule by rule, and fix
   every flaw you would point out yourself before anyone sees it.
4. A new rule goes where it belongs: one that holds on every screen here, one for a single area
   in that area's file under `docs/design/`, one about how the game behaves in
   `docs/GAME_RULES.md`. The reason a rule exists goes in `docs/DESIGN_DECISIONS.md`.
