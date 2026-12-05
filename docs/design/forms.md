# Forms: fields and choices

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching a form, a row of fields, a filter or a choice. The same rules apply here: no
names, no dates, and each rule names the test that fails when it is broken.

## Fields

- A label over its control: `Field`. A row of fields is a `.field-row` of `Field`s ending in its
  action: every label on one line in one font, every control the same height on the next. A
  `Stepper` or `SchoolField` takes `Field group`. Never a bare `<label>`, a bare control or a
  label beside its control in the row.
  Checked by: `a row of fields lines up: every control sits in a Field, labels over controls`.
- There are no hand-built rows of controls. A class of your own that lays two or more controls
  out in a row fails. The only other row of controls is the filter bar (`.filter-bar`, the
  recruit search row) of label-less filters. In both, every box stands one height.
  Checked by: `a hand-built row of fields never comes back: any row of controls is a .field-row`.
  Checked in a browser by `a row of fields stands one height: every box in a field row or filter bar matches`.
- When there's room, short fields, selects, toggles and their action share one row, with the
  action last, on the right. A status line and its switch sit on one row: the line left, the
  switch right.
- A number set within limits is a `Stepper` (lower, the value, raise). Nothing is set by
  dragging.
- A list of options (a sort, a conference, a week) is a `Select`: the device's own list in the
  system's look. Never a bare `<select>`.
  Checked by: `lists of options use the system Select`.
- Files use `FileButton`.
  Checked by: `file pickers use FileButton`.
- Labels are Title Case. The shared styles capitalize every word of a label, small words
  included ("FBS And FCS").

## Choices

- On and off settings use `Toggle`; filters and multi-picks use `Chip`. No checkboxes.
  Checked by: `on/off settings and filters use Toggle or Chip`.
- Two to four view options use `Segmented`.
- Each choice on a form is its own `ChoiceGroup label`, never two choices in one unlabeled grid.
  Checked by: `every choice on a form has its own label`.
- A pick from a grid of real things (a bowl tie-in, a network) is a `PickCard`: a game piece,
  never a plain button with a name and small text. Its mark leads in a disc tinted by its tier,
  the name is in the display face with one detail under it, its one key number stands big on the
  right with a short label, and a locked pick shows a lock and what opens it.
  Checked by: `a pick grid is game pieces: every pick is a PickCard`.
- A picked card or chip looks the same everywhere: a filled card with a check, from
  `controls.css`.
  Checked by: `picked options look the same everywhere: a filled card with a check`.
- No click-to-expand blocks.
  Checked by: `screens use no web-style expanders`.

## Player editor

Football and basketball use the same full-screen player editor in My Universes and Dynasty.
Bio and Ratings show the athlete in uniform. Appearance brings the face into view and removes
the football helmet. A feature group opens the controls for one part of the athlete’s face.
Each proportion starts from that athlete’s own features. The stepper accepts an exact adjustment
or a five-point change with its buttons. Hair, eye color and complexion use the same controls
across both sports. On a phone, the preview sits above the controls. Save and Cancel stay
within reach while the fields scroll.

Basketball's Styles tab groups each motion by use. Each row pairs a labeled style
select with a play button for that motion. The same preview stage plays the chosen take.
