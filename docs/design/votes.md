# Votes

Part of the design system. `DESIGN_SYSTEM.md` is the core every session reads first; read this
file before touching a vote card, a ballot or anything the office sends to its members. The same rules apply here: no names, no dates, and each rule names
the test that fails when it is broken.

- **Every vote is a vote card** (`.vote-card` in `commissioner.css`): the item and its projected
  result lead with the weighted yes and no count, then each voter as a set-in tile with a yes or
  no edge, then the player's vote or Withdraw in the footer. The committee (`Committee` in
  `era.tsx`) and a conference's own ballots (`ConferenceVotes`) both use it. An athletic director
  finds them on one Votes tab, in football's World and in basketball's Season.
- **A vote card says when it is decided**: its eyebrow ends with its date ("Committee Votes Jan
  24", "Members Vote Jul 4"). A proposer's Call the Vote sits beside Withdraw.
  Checked by: `every vote card says when it is decided, and a proposer can call the committee vote`.
- **Anything the office sends to its members is sent from a `BallotButton`**, in both sports. In
  a voted area it reads Send to Vote beside a plate that leads with how many members lean yes
  today ("11 Yes") over the yes votes it needs ("13 Yes Needed"), never a bare "13 of 17" that
  reads as a tally. Never a plain Save, Sign or Invite button, a select that acts on change, or a
  line of vote text.
  Checked by: `anything the office sends to a vote says so: every vote-bound action is a BallotButton`.
  Checked by: `a vote plate leads with the yes count today, then the yes votes needed`.
- **A ballot that can’t go out yet says why.** When the calendar or a rule holds it back, the
  engine's reason shows as a `StatusFlag` beside the greyed `BallotButton`; the button never
  greys out on the date alone with nothing said.
  Checked by: `a ballot that can’t go out yet says why: no BallotButton greys out on the date alone`.
- **A choice that costs something shows the cost on the choice itself**, never in a note
  elsewhere. In an area set to executive decision the button reads Decide by Executive Decision
  beside how many members are against it and the mood each of them loses.
  Checked by: `an executive decision shows its mood cost on the button that makes it`.
- **A result is a vote moment** (`MomentStage`, kind `vote`): the question as the title, the
  tally as the hero number with what was needed, a Passed or Failed stamp, every member on its
  Yes or No side, and what changes. Every part keeps its own band: the headline on the left, the
  conference's mark with the tally and the stamp beside it on the right, then the Yes and No
  sides across the full width, each listing its members in as many columns as its card holds and
  ending on its last whole row. A side nobody took is only its band. Nothing overlaps at any size.
  Checked by: `a moment fits the screen: title, hero and buttons in view, a list shows only whole rows`.
- **A weighted vote shows its weights.** A committee vote counts each seat by its weight, never by
  heads: the vote card's tiles and the vote moment's rows each carry the seat's share, the sides
  list the heaviest seats first, and the moment's bands carry no head count. What a weight is made
  of shows as columns in the Committee Weights table (strength, TV money, weight), never as a line
  of text.
  Checked by: `a weighted vote shows each seat’s weight, never a head count`.
- **A ballot shows the committee as it would stand with it.** Its Committee and Points columns
  count the ballot as it is arranged and move with every change, so a team never sits below one
  with fewer points without the table showing why. A published committee ranking shows the ballot
  points that order it (first-place ballots beside them), in both sports, never a score that
  doesn't decide the order.
  Checked by: `a ballot’s committee places and points move with it, and a committee ranking shows the points that order it`.
