# Game rules

How the game behaves: what the staff, the office, the calendar and the league may and may not do.
These are rules of the game, not of its look. How a screen is drawn is in `DESIGN_SYSTEM.md`; when
and why a rule was decided is in `docs/DESIGN_DECISIONS.md`.

Each rule names the test that fails when it is broken. A new behavior rule goes here, with its
test, in the same change.

## The product

- Nothing exports game data: no CSV, JSON, bracket, schedule, stats or save downloads. Only a
  universe file is saved to the device.
  Checked by: `nothing exports game data: no CSV, JSON or save downloads`.
- Football always plays FBS and FCS. There is no division choice.
- Stadiums and arenas never have names. Every school's are "Football Stadium" and "Basketball
  Arena", with their seats.
- In My Universes, a school's roster starts with its generated players. Edits made there carry
  into new offline dynasties that use that universe. Online leagues use the standard generated rosters.
- A league's universe is picked when the league is created, from Standard and My Universes. Every
  league card, the lobby and the join screen can view it before anyone joins, and copy it to My
  Universes.
- Names are generic but familiar, with no real-world trademarks: National Playoff, National
  Tournament, Selection Day, Opening Round, Regional Semifinals, Regional Finals, National
  Semifinals.

## The staff suggests, the player decides

- The staff never signs or re-signs anyone for a player who runs their own program. Its picks are
  suggestions the player approves or declines. Only a program handed to the staff (the delegate
  setting) runs on its own.
- A declined suggestion stays declined for the season (`declineStaff`).
- Approve All is one action (`approveStaff`) that lands the whole list at once, never one row at
  a time.
  Checked by: `approving a list is one step: no screen sends its actions one at a time`.
- Every staff pick is a real offer the budget covers, never a $0 place, so Approve All never
  signs filler.
- Every staff pick is the least offer that leads the player's bids, starting from his going rate
  and stopping at what the Player Budget has left after the offers already out. A player no
  affordable offer would win is not suggested, so every approved pick signs. This holds for the
  class and for keeping the school's own players in the transfer window.
  Tested by `a user roster that would collapse is flagged; staff picks wait on approval, walk-ons fill the floor` in `tests/roster-life.test.cjs`.
- The staff fills the positions the roster plan is short at first, then the best prospects for
  the other open places.
- The list is the whole class: a pick is priced against the picks and the offers already out
  rated above him at his position, and the places and money a dropped pick frees are filled
  again. Approving every pick leaves nothing more to suggest.
  Tested by `a user roster that would collapse is flagged; staff picks wait on approval, walk-ons fill the floor` in `tests/roster-life.test.cjs`.
- The going rate (`marketPay`) never falls as ability rises; a band no paid player sits in takes
  the rate below it, so no pick is ever priced at a placeholder.
  Tested by `the going rate never drops to zero for the best players: a staff pick is never a placeholder` in `tests/roster-life.test.cjs`.
- An offer is checked against one number, `offerRoom` (`RC.offerRoom` in basketball): the
  Player Budget of each year of the offer, less the other open offers. The offer form shows that
  same number.
- Development is the player's to set, in both sports. A player's Focus puts his growth into one
  of the ratings his position counts; left on Scheme (Position in basketball) the staff's scheme
  decides.

## Votes and the office

- A passed committee rule takes effect when the committee meets, so the season being played keeps
  its rules. The proposer of a committee proposal can call the vote early; the result still waits
  for the meeting to take effect.
  Checked by: `every vote card says when it is decided, and a proposer can call the committee vote`.
- An executive decision costs mood: each member against it loses `office.EXECUTIVE_MOOD_COST`.
  Checked by: `an executive decision shows its mood cost on the button that makes it`.
- Taking an area away from the members ("I Decide" under Who Decides) is itself a member vote at
  that area's bar. Giving it back needs none.
- An action that needs no ballot (locked opponents alone, declining an application) happens at
  once. Everything else the office sends to its members goes to a vote.
  Checked by: `anything the office sends to a vote says so: every vote-bound action is a BallotButton`.
- A new league rule goes into `lib/dynasty/league-rules.ts` and reaches setup, the rules settings
  and the committee at once, unless it is marked `noVote`. CPU realignment is the commissioner's
  alone.
- A conference vote the player hasn't cast stops the advance and sends them to cast it.
  Checked by: `advancing shows a checklist, never a review-your-decisions line`.
- A committee seat's weight is the same in both sports: its members' average strength (football
  power, basketball prestige) above a floor of 40, plus the square root of its media money, as
  shares of its whole committee (football or basketball) that sum to 100. A seat weighs the same
  in every vote its committee takes: a rule only one division votes on (a playoff field) seats
  that division alone, each seat at its committee share, and passes on a majority of the weight
  that voted. A seat with more of both never weighs less.
  Checked by: `a committee vote is weighted by strength and money, and its moment shows every weight`.
- The selection committee's ranking is the ballot points of every seat (25 for first down to 1),
  ties broken by the computed order, and it publishes those points, in both sports.
  Checked by: `the committee publishes the ballot points that set its order`.
- A TV deal with a value clause grows when a school joins by the same share of the deal as the
  share of the package's value the school adds, at the deal's expansion factor (1 by default). A
  school worth an average member brings a full member's share, so the members keep theirs; a
  bigger draw raises every share and a smaller one lowers them. A school moving up from the FCS
  always brings at least one member's share.
  Checked by: `a school worth an average member costs the members nothing on a full value clause`.
- Each member weighs a candidate from where it stands (`office.joinStakes`): its own payout
  change, the conference's standing (which counts most for its strongest programs), the games
  the school adds against its usual conference opponent (a weak school is a winnable game), a
  campus within 400 miles, and a rivalry. Members split on a school instead of voting as one.
- Members weigh a new member over `office.VOTE_HORIZON` seasons. A make-whole pays each member
  its yearly loss for up to six seasons: covering every season they look ahead takes back all
  they count against the school, and more seasons are money on top, so enough money wins any
  vote. Approving an application can carry the same make-whole as an invitation.
  Checked by: `a make-whole pays members back for everything they count against a school`.
  Checked by: `an application is approved with a make-whole, held back like an invitation’s`.
- The office agenda tags each item with its sport and opens that sport's page from either
  sport's office. Football's postseason item leaves once its last game is played.
  Checked by: `the office agenda opens each item in its sport, and a finished football postseason leaves it`.
- A TV offer goes to the members with its terms: the deal they pass signs at the yearly amount
  they voted on, whatever the market does before the rollover.
  Tested by `a conference with a person in it brings an expiring TV deal to its members` in `tests/conference-votes.test.cjs`.
- A courted member is kept with a revenue guarantee: more of the TV pool each season for the
  `conferences.MOVE_SEASONS` seasons it weighs a move over, paid by the other members in
  proportion to their checks and kept only while it stays. The office sees each courted member's
  Price to Stay, the guarantee a season that keeps it; all guarantees together can take up to
  `office.GUARANTEE_SHARE` of the members' pool. It goes to the members' revenue vote, where each
  weighs its share of the cost against what the school leaving would do to its check.
  Checked by: `a revenue guarantee beats an outside offer and is paid only while the member stays`.
- Invitations, applications and retention offers happen in the offseason review. Outside it the
  invitation shows why it can't go out yet (`conferences.ts windowBlock`).
  Checked by: `a ballot that can’t go out yet says why: no BallotButton greys out on the date alone`.
- A committee vote shows the share of the committee that sat out (a rule only one division
  votes on), so yes, no and not voting add up to 100.
- A player who can't send an offer to the vote gets no vote action at all. A TV deal before the
  conference is voted on from the Votes tab.
  Checked by: `a to-do never leads to a dead end: the TV renewal opens the real vote`.

## Money

- A TV pool is what its deal was signed at plus its escalator raises plus what schools joining
  and leaving added or took away (`media.ts poolParts`), and the screens show those parts.
  Checked by: `a TV pool shows where it came from: signed, raised and moved add up to it`.
- A member's need reads what the school is (resources, facilities, strength), never its cash on
  hand, so a grant or loan doesn't move it.
  Checked by: `a member’s need reads what the school is, so a grant never moves it`.
- The office treasury reconciles. Its ledger (`office.ledger`) runs from the opening balance
  through every dated entry to the treasury now, and the opening balance plus every entry is
  always the balance shown.
  Checked by: `a treasury reconciles: its ledger runs from the opening balance, dated, to the balance now`.
- Money comes in two pools: Player Budget (player pay) and School Funds (facilities, school tree,
  projects).
- Player pay follows one set of rules in every sport (`lib/dynasty/player-pay.ts`): a prospect
  weighs an offer's real dollars on one curve, a staff spreads its class money toward its best
  prospects instead of evenly, and a retention pitch is a raise on top of what the player makes
  (at least a tenth of his pay), opening at the gap to his going rate. Pay under the going rate
  makes a player likelier to transfer, pay well over it less likely.
  Checked by: `both sports read the one set of player pay rules`.
- Colleges don't release players: a school cuts one. Cutting pays out the rest of his contract
  from School Funds and takes him off the roster. He enters the transfer portal at once in the
  transfer window, or when the next window opens, a year older, with no transfer fee. Only other
  schools can sign him; if none does by the deadline he leaves the sport.
  Checked by: `a cut player leaves the roster, waits for the portal and only other schools can sign him`.

## Venues

- The Football Stadium and the Basketball Arena are one model (`lib/dynasty/venue.ts`): four
  zones (two sidelines, two ends), each with up to two upper deck levels and two premium levels
  (suites on a sideline, club seats on an end), a student section on one end, a renovation per
  zone, and three venue-wide pieces (the board, the concourse, the recruit lounge). Seats are
  read from the venue and nowhere else.
  Checked by: `both sports build their venue through the one venue model`.
- A venue builds one piece at a time. A deck or premium level takes two seasons (one with a
  design-build office), anything else one, and a donor campaign adds a season. While a deck or
  premium level goes up, the seats it is built over are closed (as many as a deck adds, or the
  seats suites and club seats are carved from), and the gate those seats would
  have sold counts against its payback. A donor campaign adds a season of raising money first,
  with no seats closed until the work starts. It opens before
  its season and lifts facilities and fan support once: moving the student section lifts
  nothing, and a renovation lifts as much as the zone had worn. A renovation doesn't reset the
  program's facility age; only the training facilities project does.
  Checked by: `a venue build closes the seats below it and opens with its deck`.
- Every home game records the fans turned away from a full house, in both sports. New seats
  fill only from them, game by game (a big game can turn fans away in a season whose average
  house has room), so a deck pays back only where fans are turned away; suites and club seats
  earn at the house's fill. A piece's value also counts its opening lift (facilities grade and fan
  support, which recruits and boosters notice), and its payback counts only the school's own
  share once a donor campaign's boosters chip in, where the school can run one. Staff-run schools
  run a donor campaign too and build the piece that pays back fastest, within half the seasons
  it lasts (a deck thirty, premium seats, a student section or a renovation twenty, a concourse
  fifteen, a board or a lounge ten; a third longer when boosters asked for it), from money above
  twice their reserve.
  Checked by: `a deck pays back only when the house is full, and staff-run schools build what pays first`.
  Checked by: `boosters carry part of every build, and their season of raising money closes no seats`.
- Each zone wears on its own: after ten seasons it costs demand by its share of the house, until
  it is renovated. A zone can be renovated only once it wears, and what a renovation gives back
  grows with the wear, full at twenty seasons. Zones start between 2 and 22 seasons old. A student section comes in two
  sizes: the bigger one draws more fans and lifts official visits.
  Checked by: `a worn zone costs demand, and only its first opening lifts the school`.
- A program's brand fills its stadium: most power programs sell out, and their big games turn
  fans away, while smaller programs fill as their following allows. Seats past the biggest
  venues there are (100,000 for a stadium, 20,000 for an arena) cost far more to add, so the
  giants rarely grow.
  Checked by: `a big brand sells out where a small one has room, and giants rarely grow`.
- Fans in both sports remember ticket prices: a season priced over a fair price costs fan support
  by how far over, the same in football and basketball. Every school opens at a fair price, and
  staff in both sports price for the best gate less the fans a price drives off.
  Checked by: `fans in both sports remember a season of pricey tickets, and staff weigh it`.
- A save's venues are checked like the rest of a school.
  Checked by: `a save’s venue is checked: levels, zones and its build`.

## The calendar and the postseason

- A published football or basketball schedule stays in place through the season. Athletic
  directors plan future nonconference opponents from School → Scheduling during their sport’s
  offseason. Commissioners negotiate for their member schools from Conference → Scheduling.
  An invitation can cover one or two seasons. Each game sets the host, site, and guarantee.
  A school can accept or decline incoming mail and withdraw a pending offer it sent. CPU opponents
  answer on the next advance. Human opponents in online leagues answer from their own inbox.
  Signed games enter the schedule for the agreed season. Played games keep their original results.

- The host keeps the home gate. At a neutral site the two schools split it. An agreed guarantee
  moves from the designated host to the visitor once the game has a final score. In football it
  replaces the automatic cross-division payment on that fixture. Basketball's annual gate accounts
  for the games each school actually hosted and its share of neutral dates.

- Simming to a postseason round plays the calendar on to that round's date, so every game of
  every sport before it plays too, the same as Sim to Day. Bowls play on their own dates the same
  way. The first time a player does it in a dynasty with more than one sport, a confirm says so.
  Checked by: `every bracket is the one BracketBoard, drawn like a TV bracket, and simming one runs the calendar`.
- Moments that happen during a sim wait until the sim ends.
- Sim Game plays the game on Home's stage in both sports: the calendar runs through that game's
  day from wherever it stands (a new dynasty's preseason included) and stops the morning after.
  Checked by: `Sim Game plays the game, even from the preseason, and stops right after it`.
- A basketball conference tournament's bracket is set from the final standings the night the
  regular season ends. The calendar stops once before the tournaments tip off; the bracket, the
  school's next tournament game and what the tournament means for its bid (In the Field Either
  Way, On the Bubble, Must Win for a Bid, No Bid This Year) show until it plays.
  Tested by `the conference tournament is set before it plays: bracket, schedule and stakes` in `tests/hoops-moments.test.cjs`.
- Field sizes a league can choose: football 4, 8, 12, 16 and 24; FCS 12, 16 and 24; basketball
  64, 68, 72 and 76. A seed with a bye enters in its first game.
- Basketball's NET counts each game half for who won and half for the margin (capped at 15),
  after home court. The committee takes every NET top-30 team and then winning records.
  Tested by `the committee picks at-large teams by résumé, not conference` in `tests/hoops-depth.test.cjs`.
- A conference champion crowned without a title game always names how: Title Game, Outright, or
  the tiebreaker, in the history, the standings and the headline.
  Checked by: `a champion without a title game always names its tiebreaker, in both sports`.

- A signed class stays listed under Your Class in both sports, recruits and transfers alike, after
  it enrolls, until the next recruiting cycle opens.
- Booster and fan asks run one athletic year, July to June, and are judged when it ends, so an ask
  about the winter or spring (the National Tournament, a February upgrade) is never marked Missed
  in the fall.
- A conference move pays out the TV deal that was quoted for it.
- An offer opens at the amount the board showed for that player.
- Retention talks are open until the regular season ends, then run through the transfer portal;
  Portal Watch names the stage.
- A showcase or visit a school hosts ends with how it went for each visitor (loved it, enjoyed it,
  left unconvinced) in the school's news.
- A sim that stops early for a deadline says what it stopped for. A sim of several weeks shows a
  recap for each week, not one total.
- A bye in any bracket is not a game: the seed waits in its next game, on the board and in results.
  Checked by: `a bye is not a game on the bracket board`.

## When moments open

- Every game the school plays gets its recap, a lone basketball game included. A playoff round
  the school sits out (a bye) still gets one: the round's games under the round's name.
- The full-screen bracket opens on its own when a field is set and when a champion is crowned,
  for every player whether their school is in it or not, in both modes and both sports.
- A new season opens with What's Changing when the offseason changed anything: league rules the
  committee adopted, and conference moves and votes.
- The result of a member vote and of every committee vote, called or at the meeting, is its own
  vote moment.

## Both sports, both modes

- The sport switch picks which team Home, Team, Recruiting, School and World show. A link or
  action on one sport's screens opens that sport's page, never the other's.
  Checked by: `basketball Home’s links open basketball: its screens hand every link their own sport`.
- Team is the player's own team in both sports. Any other school's roster opens from its school
  card.
- Any prospect still deciding can be invited on a visit in both sports; basketball's showcase
  lists every open prospect, not only the board.
- A sim of a week's slate reports how far along it is while it plays.
- A to-do always leads somewhere the player can act: Plan Expiring Contracts opens the contracts
  board, an Outbid to-do opens Your Offers, basketball's Pitch Players to Stay opens Portal Watch
  and a coaching stage opens Staff.
  Checked by: `a basketball to-do opens the tab it names: pitching players opens the pitches`.

## Stops, standings and bowls

- To Next Stop stops at every postseason step of every sport the dynasty plays, as athletic
  director and commissioner: conference title games, bowl season and the national championship;
  conference tournaments, Selection Day and each National Tournament weekend. The advance bar
  names the next one. An online league's turns stop for postseason weeks with people's teams in
  them.
  Checked by: `To Next Stop stops at every postseason step in both sports, as athletic director and commissioner`.
- A commissioner has no part in recruiting: no stops, to-dos or calendar entries for signing
  days, the portal or a program's offseason. After football's national signing day and
  basketball's spring signing day the office sees one summary: each member's class by its
  national rank (`moments.classMoments`).
  Checked by: `a full season plays out, applications arrive and approved schools join`.
- A step that reaches the offseason review opens the membership window with it, so the world on
  screen is the one the next action reads.
- Teams that haven't played a game stand in name order; tiebreakers start with the first game.
- Media poll voters and the committee rank by the whole resume, the same model in both sports
  (`poll-memory.ts`): the team's rating (starting from the preseason view and moving off it as
  games come in), its strength of record (each result against what a top team would do, so a loss
  to a strong team costs little and one to a weak team a lot) and its share of losses. Nothing
  moves a team a set number of places and last week's ballot isn't carried. One loss among many
  wins is a small step; a losing record doesn't rank. Head-to-head orders teams side by side;
  when two teams split their games, the latest meeting (a title game) counts. The final poll in
  each sport puts the national champion first.
  Checked by: `a resume weighs who a team played: one loss on a good season is a small step`.
  Checked by: `a losing record isn’t ranked, however strong the schedule or the preseason view`.
- Once a playoff or tournament field is set, the polls keep its order: a team knocked out never
  ranks above a field team that went further, and the champion is first.
  Checked by: `a bracket keeps its order in the polls: a team out of the field never passes one still alive`.
- Recruiting classes rank by one score in both sports: each signee's value (a transfer by his
  ability, a recruit by his composite read on the same scale), the best counting most and each
  after a little less. A school with no signees has no class rank.
  Checked by: `both sports rank recruiting classes with the one class score: no class has no rank, depth decays`.
- Basketball follows a football realignment when the membership window closes: a basketball season
  that hasn't tipped off takes the new conferences and a new schedule at once.
  Checked by: `basketball follows football conferences and shares one media deal`.
- A commissioner's calendar entries open the office page they belong to: school events TV &
  Payouts, the membership window Expansion, everything else World. The advance bar's next stop
  or deadline opens the Calendar.
- When there are more bowl-eligible teams than bowl places, the best records go first; a
  ranking only breaks a tie.
  Checked by: `bowls pair eligible teams outside the playoff, once each, avoiding conference matchups`.

## Games

- A simulated football game scores like a real one: a talent gap gives the better team a
  team-wide edge that flattens as the gap grows, and starters leave a rout once it is decided (the
  side behind needs more scores than it has drives left, a touchdown and two on each), so a mismatch ends in a blowout, not an arcade score. Over a season's
  schedule the scores sit inside the real 2025 range in `football-game-baseline.json`.
  Tested by `a season's simulated scores stay inside the real range` in `tests/football-realism.test.cjs`.
- Both football engines, the live game and the ratings sim, are each tuned to real 2025 college
  games (`football-baseline.json`, `football-game-baseline.json`) and never to each other: points,
  margins, completions, yards a catch, interceptions, sacks, yards a carry, runs for a loss and
  long runs, fumbles, field goals and penalties. A gap is closed by fixing the behavior behind it
  (a fit, a read, a block, a rule), never by a correction on the result.
  Tested by `staff-played live games score, pass and run like real ones` in `tests/football-gameplay.test.cjs`
  (points, margins, completions, interceptions, yards a carry, penalties) and `a season's
  simulated scores stay inside the real range` in `tests/football-realism.test.cjs` (points,
  margins, routs, penalties).
- The football ratings sim reads every player against the league: a throw, a catch, a read, a
  scramble, a return and a kick each take the man's skill against the average FBS starter at his
  position this season, so an average starter plays to the real college rate and a ratings shift
  across the league moves no rate. Its clock runs by the rules: after a run or a catch in bounds
  the next snap waits out the offense's own pace; a flag on a running clock restarts it on the
  ready signal unless the pass fell incomplete; a ball out of bounds early in a half restarts on
  the ready signal; a side behind before the clock is in the game goes up-tempo, not the
  two-minute sprint; and no snap comes before the officials spot the ball. A side whose lead is
  safe enough that it milks the clock runs the ball too.
  Tested by `a comfortable second-half lead prefers clock and run management without changing the recorded score`, `a throw, a catch
  and a kick read the man against the league average, whatever scale the ratings sit on`, `a flag on a
  running clock starts it again on the ready signal, unless the pass fell incomplete`, `behind
  before the clock is in the game, a staff goes up-tempo, not the two-minute sprint` and `no
  snap comes before the officials have spotted the ball, however fast the offense goes` in `tests/football-realism.test.cjs`.
- Live football plays five-minute regulation quarters. The final box score and Dynasty totals
  scale counting stats to 60 minutes. The score and play log show the actual game. Checked by:
  `paused football stats count official receiving credits and scoring by period`.
- Football has one playbook (`lib/dynasty/plays/`): formations with every player's alignment,
  and plays and defensive calls with every player's job. Each offensive system (spread, air raid,
  balanced, power, option) and defensive system (even, odd, nickel) has a call sheet, the plays
  it draws up in the formations it uses and how often it calls each. Coaches call from their own
  sheet; the ratings sim reads summaries worked out from the jobs, so depth, side, protection and
  box count come from the play itself (the box is the defenders standing in it at the snap,
  tackle to a step outside the end and seven and a half yards deep, plus any blitzer). The user
  calls from the same sheet: formation (or front) first, then the play, each drawn from its real
  routes, blocks, rush lanes and zones.
  Tested by `every system sheet runs and throws from each formation it lists` in `tests/playbook.test.cjs`.
- Football staffs choose by what a choice is worth, never by set habits. Every staff knows how
  each kind of call goes against each kind of defense in each kind of situation (the open field,
  short yardage, the red zone and the goal line), and each kickoff and punt against each
  return, from the coaches' answer key (`lib/dynasty/live/football-film.ts`): real college
  football's carries, catches, sacks and picks, moved by the matchup the way any coach knows it
  (a run better against a light box and worse against a loaded one, the quick game and screens
  against pressure, crossers and verticals against man, the flood and the dig against zone,
  play-action against a loaded box, the underneath against prevent), written once and never
  filmed from the engine. A
  staff calls from its sheet in its game plan's run and pressure shares, each kind of call more
  the surer it is that it leaves the down better here (the film against the calls it expects:
  the other side's system as film of it shows it, never its game plan,
  moved by today's snaps, gone over between series; the score's say in its odds of winning:
  ahead, the clock run and the safe snap; behind, the clock stopped and the long shot). Before it
  has seen a snap today its sense of a snap and of a drive is the film's, and it reads the other
  side's defense only by what the tape shows (the box, five or more coming, man or zone). A staff
  that has the game won (decided, as above) runs the ball rather than run the score up, and
  both staffs play their reserves; until then both play their starters. Nobody benches before
  the fourth quarter, and then only once the side behind needs more scores than the game has
  drives left, an onside kick after each score; two scores is still a game while the side
  behind has a drive left. A side ahead takes the
  whole play clock once it is sure of the win (its odds of winning). It plays the clock by its odds of
  winning: it hurries or takes the whole play clock where the seconds move them by a swing it
  feels, kneels when kneeling on every down left runs the clock out (before the half, too, when it has no
  way into field goal range in the time left, its snaps reckoned as throws against the clock: a real
  college dropback's yards, with a throw not caught or a catch out of bounds stopping the clock and
  each timeout saving the time between two snaps (`before the half an offense with timeouts throws
  against the clock instead of kneeling`), and takes the
  whole play clock when backed up there with knees not enough; the defense then spends its
  timeouts when the seconds they save get it into range after the punt, as they wouldn't
  without; the end of the half is its own deadline, the game going on after it; in the second
  half the time it reckons its timeouts against is the game's, never the third quarter's, so a
  side keeps its timeouts at the end of the third: `late in the third quarter a staff keeps its
  timeouts: the game has a quarter to go`), spikes when a snap ending in
  bounds would leave no time for the next, throws it up on the last snap of a half when a
  touchdown does more for it than a field goal (and on the game's last snap behind even when no
  score wins it any more: never a run off the sheet), and on fourth down drops a kick or a punt that
  leaves it worse odds of winning than going for it, a miss giving the ball back at the spot of
  the kick (the twenty inside it). It knows the other side's kicker by what he has shown today,
  his makes and misses and his punts against a usual kicker's, and weighs the other side's drives
  by what it has seen of them, never by what that side knows of itself; a defense's staff picks
  its call by what it has seen of the offense, too. A kicking staff expects the
  field goal block the other side has shown it today (the middle when it has shown none), since
  it knows the other side's rushers only as usual starters. A staff fakes a kick, and a return unit
  sets for a fake punt, by the answer key's odds of that fake against the unit set for the kick:
  the receiving staff reckons the kicking side's punt from what it can see of
  its kickers, and sets for the fake when faking would beat the punt for that side; once a side
  has shown a fake in a game, nobody is fooled by another. Offenses call their heavy short-yardage sets and the
  sneak only with three yards or less to go or inside the five. Defenses match the
  personnel they see: a set with no receivers gets the heavy front anywhere on the field. Kickoffs, onside kicks and
  punts go by the kicking side's odds of winning against the return the other staff answers that
  look with. A tired man sits when the next man is worth more over this snap and the next, the
  game plan’s depth rotation saying how much the next one counts. The depth chart sets the
  starters and reserve order. Outside crunch time, the next available reserve with half to
  a full snap’s worth more energy spells the starter, depending on the rotation setting.
  Staffs keep their starters on in the fourth quarter or overtime with the game within
  eight points. Quarterbacks, kickers and punters do not rotate for fatigue.
  A snap costs a man's energy by how hard he runs and how much he is in contact: a usual snap two to
  four percent, a long all-out sprint ten or more. Kicking and snapping cost next to nothing: from
  the kick on, the kicker of a kickoff or a punt and a punt's snapper trail the coverage at a jog
  (two fifths of his top, his legs held to it in play and in every read of him), so a kick costs
  the kicker about one percent and a punt the snapper his block before it and a percent more
  (`a kicker and a punt snapper trail the coverage at a jog: a kick costs them next to nothing`). On the field he gets none of it back between
  snaps (the walk back, the huddle and the line are no rest), so a drive wears him down; his
  breath comes back only on the bench, in a timeout (the two-minute timeout too) and between
  quarters. A series on the bench gives it all back but for the little a game wears him for good,
  and halftime most of that. Tired, a man has less body (to seven tenths of it when spent: speed,
  first step, jump, plants, strength, reaction) and plays a little below his other skills, but
  he throws as he does fresh (`stamina wears a starter down over a drive so staffs spell men` and
  `a tired man is spelled, but not in crunch time; and a throw never tires`). Every read of a man's speed takes the legs he has left: an opponent's tiredness is
  seen as it is, and how hard a man works is his speed against his tired top (`every read of a
  man's speed is his tired speed`). A score is worth its points
  less the other side's drive from the kickoff after it (a safety, two points and the other
  side's drive from the free kick), the same as a punt or a turnover leaves the other side the
  ball. In the live game a man plays on his own ratings, with no form for the day.
- Every defensive call keeps gap integrity: one man in each A, B and C gap on both sides and a
  force on both sides. Rushers and blitzers own the gaps they go through, a stunt the gap it
  loops to, and the line slants inside when a blitzer takes a lineman's gap (across the center,
  away from the blitz, when nothing is open inside him). The rest fit what is
  left, nearest first; a man on a wide receiver and a deep third, half or middle stay in coverage.
  Every coverage also has eyes on every receiver it can face.
  Tested by `every defensive call fits every gap and the force on both sides, once each` and `every coverage accounts for every receiver it can face` in `tests/playbook.test.cjs`.
- A defense lines up on the formation in front of it: a man over a receiver stands over him, an
  apex backer splits the end of the line and the #2 receiver.
  Tested by `the defense lines up on the formation in front of it` in `tests/playbook.test.cjs`.
- The force on a side comes from a man on that side of the ball, or from the end rushing with
  contain there; never from a man lined up across the formation.
  Tested by `every defensive call fits every gap and the force on both sides, once each` in `tests/playbook.test.cjs`.

## The live game

- In the live game, after a made basket the game clock keeps running while the ball is put back
  in play, except in the last minute of the second half and of overtime, when it stops until the
  ball is touched in bounds. After a whistle the clock is already stopped and starts on the touch.
  Checked by: `basketball: the clock keeps running after a made basket, except in the last minute`.
- In the live game every block, shed, tackle and shot is decided at the moment of contact from
  the two players' skills, and a player's speed, acceleration and turning come from his skills.
  Checked by: `football: a better tackler brings the back down more often`.
- The live engine plays from the same playbook as the ratings sim: each player runs his job from
  the play or the call, the defense lines up on the formation in front of it, and the snap is
  taken under center hand to hand or caught in the gun and pistol, where the catch is the
  passer's hands on a ball coming at its pace, off his chest by how good the snap was, wet or dry:
  a snap off his hands is his fumble, live. The man taking a snap watches it all the way and his
  hands go to it, and he handles it with the rating of his job: a passer his ball security, a
  punter or a holder his kick accuracy, anyone else his catching. Motion runs before the snap,
  and on a jet sweep the staff's snap goes on the runner's timing, not the count: when he is a
  call and a snap away from the mesh. At the mesh the back runs his track and the quarterback
  comes to it: he steps up or back to the depth the back will cross at, and when he can't get to
  the mesh before the back does he takes the shortest way onto the back's track, so the ball
  meets the back there. A back who goes by his hands without the exchange leaves the quarterback
  to keep it at once. The ball is held out to the one back the exchange is with: a lead back
  going by the quarterback is no mesh, and the defense runs down the back the ball is shown to.
  Checked by: `the lead back going by the passer in a handoff is no mesh: the ball is held out to one back`. A toss is
  pitched to where the back will be.
  Checked by: `football: every handoff and toss in the playbook plays out against the defense lined up on it`.
- In live football a read of the offense's own steps, which its own men know (the snap, the
  mesh, the routes), runs the same steps the play runs: the snap gets to the passer
  on the center's release and its flight, the back's run into the mesh is his own run tick
  for tick, a rusher's race round a blocker is the rep a tick at a time, and a receiver gets to a
  ball off his line by his catch's reach and his legs across. The passer's drop, his steps to the
  mesh, a screen's linemen's way out to their spots and the huddle's jog to the line are given on
  the man's own legs, a run to a stop at the spot in closed form (down the line and up to his
  spot for a screen's lineman), never played forward on a copy of him. A tackle's reach is the tackler's straight run into it, given from his speed
  and acceleration. A man on a back or tight end who stays in to block is pictured sitting in the hole,
  as he plays it (whether he would peel and rush instead is his call and doesn't show).
  Checked by: `the snap's read is the snap itself: in the passer's hands on the tick the read says`, `the back’s run into the mesh as the reads see
  it is the run he makes`, `a passer’s drop as his reads time it is given on his own legs, and he
  is set about when it says`, `no read of a screen line, a drop, a huddle jog or the passer to the
  mesh plays legs forward`, `a tackle’s read of
  where its arms get to is the tackler’s own steps into it`, `a rusher’s race round a blocker is
  read a tick at a time`, `a passer pictures a man on a back who stays in sitting in the hole, as he plays it`.
- In live football the passer's read of his protection is given from where the men are now, never
  played out on copies of them: each free rusher, the inside one first, is taken by the spare
  protector who gets onto the rusher's line to the passer soonest, when he gets there before the
  rusher gets to the passer; a pile coming at him comes on at the pace the rusher is driving it,
  onto him when the rusher's arm gets round, as often as the blockers still on him fail to hold
  it; a bull rush that wins drives its blocker back a step, over the strike and the blocker's
  reaction. A rusher racing round a blocker is held each step by the hands still on his chest.
  Checked by: `a passer's pickup is given: the nearest spare protector takes a free rusher he gets
  to first`, `a bull rush drives its blocker back a step, no more than the ground to the passer`,
  `a rusher racing round a blocker is held each step by the hands still on his chest, as his rep
  has him`.
- Live football defenders take assignments from the play call. Once the runner is recognized,
  an available defender leads pursuit and nearby outside defenders preserve leverage. The group
  holds those jobs through a reaction window and refreshes them when possession changes.
  Approach and contact share the same reach geometry. The defender starts a solo attempt once he
  can reach the runner and enters the paired animation when the contact holds. Later contact can
  add a tackler to a live pile.
  Checked by: `a close defender facing away keeps pursuing instead of locking into a tackle`,
  `a tackle at its contact marker still needs a body hit or a reachable grab`, and
  `a live dive shares its loading and landing phases until the play resolves`.
- In live football a chaser deep of the man with the ball takes a spot that beats both his runs,
  up for the goal and on the way he is going, each given as the man's straight run built up from
  the pace he has now to his top speed, ending at the goal line or the sideline: a man walking
  behind the line has no run at full speed yet, so the chaser closes on him.
  Checked by: `a deep chaser closes on a carrier walking behind the line, whichever way he
  jiggles`, `a deep chaser's angle is given: on the carrier's straight run for the goal`.
- In live football a defender in a block who has read the run fights toward where he meets the
  runner as a pursuer does: the first spot on the runner's way his legs get him to, or where the
  runner is a while on when there is none.
  Checked by: `a defender in a block fights to where he meets the runner on his legs, never a
  spot past their reach`.
- In live football a deep man's area takes a receiver only when his legs get to where a throw
  now would find the receiver within the throw's time: the one throw the passer would put on him,
  a dart or a loft as the passer gives it. A defender weighing a grab on a man running away from
  him times the man's run by that same throw; a read that only asks whether a man is
  there by a time gives his exact time when he gets there sooner, and never a sooner one.
  Checked by: `a deep man's area takes a receiver only when his legs get to where the throw would
  find him in its time`, `a man's legs followed only as far as a read asks give his exact time
  when he gets there sooner, and never a sooner one`, `the ground a man running at a deep man
  gains is the same run of their legs, step for step`, `a passer's look weighs a rusher's moves on
  the men on him once, the same odds as worked out fresh`.
- In live football a passer feels a rusher in a block coming every way the rush gets him off it:
  round the man, a move that beats him, and, with the passer in the rusher's arm's reach past the
  men on him, an arm fought free of their hands and onto the passer on the clock of his moves.
  Checked by: `a passer feels a rusher in a block reach past it onto him, as the rush has it: an
  arm fought free on his moves' clock`.
- In live football a ball carrier weighing a spot reads a defender in a block the same way: with
  the spot in the defender's arm's reach past the men on him, an arm fought free of their hands
  and onto him once the defender's hands are set, he is between moves and he has seen the man
  run with it, at the odds of the same rated roll as a rush move on every man on him, two of them
  landed (one with an arm on him already) and into the tackle with no getting round anybody, as
  the play has it. Onto a runner going by, the arm only has to come free of the hands on him: the
  roll is the ratings and how long the block has held him, however the blocker's body stands to
  the runner (onto the passer it is scaled by how square the blocker is on his way, as any rush
  move). Checked by:
  `a runner's read of a blocked man's arm onto him at a spot in its reach past the men on him has it as the play does`
  and `a man in a run block gets an arm onto a runner going by on the rated roll, once he has seen
  him run, however his blocker stands`.
- In live football a defender in a block who fights one arm free of the blocker's hands onto the
  man with the ball (a carrier or the passer) has only a fist in his jersey: the block still holds
  the rest of him. The fist pulls on the man no harder than the defender's feet anchor it, against
  the man's legs driving away, so a back running by tears out of it or out of reach and one stood
  up in front of him is held there for others to finish. It is no hold. The other arm fought free
  too gets him off the block and into the tackle or the sack, unless the blocker's hand catches
  his jersey as he comes off: held there, his fist stays on the passer. Checked by:
  `a blocked man's first arm onto the man with the ball is a fist in his jersey, the rest of him still held; the second gets him off`
  and `a run defender in a block fights an arm free onto a carrier who comes into his reach`.
- In live football a run defender in a block works no shed move on his blocker until his punch
  has his hands on him, the same wait a pass rusher has: no move the tick they meet. Checked by:
  `a run defender works no shed move on his blocker till his hands are on him`.
- In live football a runner reads a man in a block getting off it by the shed move that man would
  make in the play: the move he would pick against the first man on him, at the share that move
  beats every man on him (a bull rush never sheds), less the last man's grab if his hands are
  inside, each try the move's own time plus his hands coming back, starting once his punch lands.
  Checked by: `a runner's read of a blocked man getting off his block is the play's own shed move`.
- Live football uses a short view of moving bodies and block leverage to choose a lane or cut.
  A blocked defender occupies space, with less ability to close a lane. A back reads openings
  near the line and a runner in space weighs the next cut. Returners and receivers use those
  same considerations from the catch point. The passer scores the catch at its depth with credit
  for immediate room to run. Pass protection, route and ball flight reads use game movement and
  the ratings of the players involved. A zone defender updates his receiver once a reaction.
  Checked by: `an open-field runner reads an available cut near contact and does no whole-run forecast`,
  `a passer weighs the one throw to each man fresh every tick, and his eyes picture the man they are on fresh`,
  and `a zone man picks the receiver he plays once a reaction, playing the one he has in between`.
- In live football a passer has two throws: a bullet, his flattest line with all his arm, and
  touch, the lowest arc over the reach of the man in the ball's way as the passer sees him: at
  least halfway along (over the man underneath) and at most a step short of the catch (dropped
  in over the man on the receiver, a jump ball when he is right on him). With nobody in its way
  touch clears a man halfway. A person's hold or double tap on a receiver's button both throw
  touch. The staff's passer puts one throw on each man, its kind given, not weighed both ways: a
  bullet, unless a man is under its line past halfway and short of the receiver's hands, as the
  passer sees him, then touch just over his reach. A man at the catch itself plays the catch, not
  the line. Set in the pocket, a touch throw that goes up past forty-five degrees is thrown with the
  arm finishing up.
  Checked by: `touch is one arc over the man in its way: halfway with nobody there, dropped in
  over the man on the receiver`, `a set passer's arm is the throw he chose (bullet, touch, touch
  lifted high), and with the rush on him inside his windup it is off his back foot`.
- In live football a passer prices a throw's pick as the ball over 20 yards back from where it is
  picked: the run back a pick is reckoned to get, not a run pictured for each man who might make
  it.
  Checked by: `a passer prices a pick with the run back a pick is reckoned to get`.
- In live football a passer's look over his lanes on his feet (in the pocket or scrambling)
  weighs every one, a share of them each tick over the time he takes to look again. He goes by
  every lane as he last weighed it: the ones his look under way has got to, and past them the
  ones his look before had, so nothing he acts on is older than a reaction. A back's look at the
  line and a runner's look over the open field (a returner's too) are whole every tick, every
  lane and way as he sees it now. A chaser works out his spot on the carrier (his cut-off, or
  deep of him his spot goal side) fresh every tick from what he sees, and so does a defender in a
  block fighting to the runner. A defender knows whom a ball in the air is
  meant for a reaction after it is thrown, and a ball knocked off its line a reaction after the
  knock. A deep chaser's spot on the carrier passes over a spot his legs can't make in the time,
  as later than it.
  Checked by: `a passer takes in a look over the ticks till his next one, every lane weighed once,
  a share a tick`, `a passer goes by every lane as he last weighed it, none older than a reaction`,
  `a ball carrier's look at the line and over the open field is whole every tick`, `a chaser's
  spot on the carrier is worked out fresh every tick from what he sees`, `a defender in a block
  re-aims on the runner fresh every tick, as a chaser does`, `a defender
  knows whom a throw is meant for a reaction after it, the ball in his eyes`, `a chaser's spot on
  the carrier passes over only spots his legs can't make in the time`.
- In live football every read of where a man on his way will be (a chaser's cut-off and meet, a
  key's and a rusher's run at the passer, a cover man's drop and deep reach, a pitch, a lead, a
  receiver in the open, a man in a passer's picture, the carrier as a tackler's arms get to him,
  a carrier's tuck, a cut block's read of the ball, a lineman going down the field) runs that
  man's legs as the reader knows them: from the speed he has now, speeding up as his
  acceleration and freshness take him to his top, on down the sideline once he gets to it.
  Every read of how soon a man gets to a spot (who meets whom after a catch, the men on a
  runner's way, a pitch man, a rusher at the kicker, a lead blocker past the line, the last
  ground of a catch run) is his rated legs' time there. Nobody is moved on at the speed he has
  now, and no run is timed as ground over his top speed or by a leg sum of the read's own; the
  most speed a man could have only bounds which reads are worked out. What a man sees of
  another (a reaction late, carried to now by how he reads him) is his eyes, not a read of where
  the man will be.
  Checked by: `a read of where a man on his way will be runs his rated legs, never his speed now
  held on`.
- In live football the ball in the air follows one law, the same for the ball flown and every
  read of it (a passer's throw and his picture of it, his range, a kick and every read of the
  kick, a pitch, a snap, a tip, a muff, a fumble, a ball knocked loose): gravity brings it down,
  and the air drags on its whole flight, up and down as much as along, at the push of its pace
  through the air as it leaves (its velocity less the wind's): every part of its velocity through
  the air falls off as e^(−k·|u0|·t), closed form, and the wind carries it besides.
  A starter's whole leg punts about 57 yards in the air with a hang of four and a half seconds
  (about 45 and four seconds at his usual swing) and carries a field goal over the bar from
  about 55; a kickoff with his whole leg comes down near the goal line. The start that puts it on a spot in a time is that law's exact answer, and a thrower's or a
  kicker's arm or leg sets how soon he can get it there. Nothing in the air is read in still air
  or with an averaged drag. A throw's and a kick's range is that law's longest through the day's
  air and wind along the way, and so are a staff's field goal and punt odds and the longest throw
  it plans on (the day's wind along the way the side attacks). A pitch's pace and a hand's swing go by the man's arm strength (an
  ordinary arm pitches at 9 yards a second and swings at 6 m/s). Every snap goes right to the
  man's hands. A kick unit's timing is this snap's and this kicker's (the snap still to come, the
  catch, the hold, the kicker's or punter's own legs through his steps), and an official judges
  whether a fouled man could have got to the ball by his own legs.
  Checked by: `one law of a ball in the air: closed form, exact aim, drag on its whole flight, and
  wind`, `a passer's throw and his read of it are one law, through the snap's wind,
  and a stronger arm gets it there sooner`, `every snap is clean: right to the hands, whatever
  the snapper, the weather or his legs`, `a pitch and a hand's swing go by the man's arm (THP),
  and a kick unit's timing is this snap's and this kicker's`, `a kick drags through its whole
  flight: a starter punts about 57 with a 4.5 s hang, kicks over the bar from about 55, and its
  read is its flight`.
- In live football a man of the other side is read on his real ratings (his legs, skills and
  reaction), his top speed and burst off only by the reader's awareness, a margin drawn each
  snap; nobody is pictured as a usual man of his position or by the fastest he has shown that
  day. No staff decision rides on how the game has gone so far: down and distance odds, a
  drive's length (a usual drive's snaps at the two sides' tempo), how a side's drives end, what a
  side calls, the other side's kicker, the snap count and a pre-snap rush all come from the one
  general answer, the same from the first snap to the last.
  Checked by: `a man of the other side is read on his real ratings, his pace and burst off only
  by the reader's awareness, nothing kept from snaps before; the passer weighs his own
  disguise`, `no decision value is an average of the game so far: down odds, drive length and
  kick stakes are the general answer`.
- In live football a read of when a man gets within reach of a spot (hands to a ball, arms to a
  carrier, a tackle's reach) is his run till he is first that near it, wherever round it; a
  pursuer has the man with the ball once he is within a tackle of him. A man playing a ball
  through the hands runs at the slowest pace that still gets him there as it does, by his own
  legs. Each man's catch is read up to his own leap, every tick of the ball's way. A read that
  asks only whether his hands get to a ball by a time follows his legs a tick past that time and
  no further. A passer's picture of where his receiver meets a throw looks for the spots the
  receiver's hands make in the time first, and runs his legs out in full only when he makes none.
  Checked by: `a read of when a man gets within reach of a spot is close to his own run till he
  first is, wherever round it`, `a pursuer has the man once he is within a tackle of him, as his pursuit
  goes for him there`, `a read of whether a man's hands get to a ball by a time follows his legs
  no further than that time`, `a passer's picture of the catch looks for the spots the receiver's
  hands make first, and comes out as running every spot out does`.
- In live football a defender a blocker picks up on his way to the ball is held from where the
  two meet: his read of the play counts his run to the meeting once, then his way off the block
  and on from that spot. A read never rules out a spot a man's own legs get him to in the time.
  Checked by: `a defender a blocker picks up on his way is held from where they meet, and gets
  there as often as he is off it in time`, `a read never rules out a spot a man's own legs get him to in the
  time`.
- In live football a passer pictures the catch where the receiver's own play meets the ball: the
  first spot on its line his hands get to, up high when he comes back to it, and when a man is
  on him (beside or on top of him) running on with it the last spot up high before it is down
  to his chest, where his run takes him under it, never pulling up to wait for it (one on his
  hip, trailing him by more than their two bodies, he runs on under it to his chest with), over
  all of its flight, and his hands close on it there, never a tick sooner while that pick stands
  (one he has no pick on is his wherever it comes in his hands)
  (a ball his arm can't get there in the time meant comes on later, and he takes it then; one
  past his arm's range comes up short at its end, in his picture as in his throw); with
  none for both hands, the first one hand gets to, else the one he comes nearest. He pictures every man in
  coverage from where he is now, given, not played out on a copy of him: a zone man where his zone
  play's rules take him, his legs there given (the man out on a route in his area once he has had
  a reaction, played under his route underneath or over the top of it deep, where his eyes have
  that man then; with nobody there, an underneath man with every man out coming after the passer,
  else on his landmark, and a deep man resting over it at his backpedal); a man on a back or
  tight end who stays in sitting in the hole; a man on a receiver where his own man play takes
  him, by his technique (press on his hip, off and bail keeping his cushion on his backpedal,
  trail a step behind; a zone man carrying him by his zone's cushion; once turned and running
  deep with the man, only what that run loses, never the backpedal's cushion), on the man where his eyes
  have him then, a reaction behind and, early in the route, later still by the route's sell
  against the man's cover skill, his legs there given. He tells a man on a receiver from a zone
  man by how he is moving: a man near a receiver moving with him is on him, else he is a zone man
  running to his landmark. His
  picture of a defender's break on the ball is his time there, given (his run to it from where
  he is as he reacts), at the spot on the ball's line nearest him and at the hands; a man nearer the
  spot than the receiver is in front of him whether he came from underneath or over the top; and
  the miss he pictures is the release's own spread, wider off balance. A corner who gets in
  front of the receiver first goes up for a ball over his head, or turns to it if he has the time.
  The quarterback scores a catch and potential pitch by the space available for the next step.
  Checked by: `a passer pictures the catch where the receiver's own play meets the ball`, `a passer
  pictures a zone man by his zone play's rules, given`, `a passer pictures a zone man at his landmark
  and a man cover man by his own man play`, `a passer reads a defender breaking
  on a ball by his own run to it, setting at the spot as his play on the ball has him`, `a passer pictures his throw's miss as his release's own: off balance, wider`, `at the snap the passer has the men
  he cannot see where his eye placed them`, `a corner in front of the receiver who gets there first
  goes up for it, or turns to it in time`.
- In live football a quarterback on a zone read gives it when the back's own ride and run to
  his hole get him there clear of the man he reads (that man's run to him, within a dive); the
  ride is run on up the field through the hole, so a key waiting past the line is in it, and the
  back weighing his lanes counts the man the play leaves unblocked among the men he races. A
  throw-away that crosses the line is flagged for an ineligible man downfield like any other
  throw. A man playing a ball in the air who is still unsure where it comes down (the receiver,
  or a cover man playing it through the receiver's hands) gets there early by as long as that
  doubt takes him to run: early he can wait on it, late it is gone.
  Checked by: `a cover man on a deep receiver is on him when his hands go out for it, not run on
  past him`.
- In live football a defender reads run or pass from his keys as he sees them, in a block or not:
  how the linemen have come off the ball since the snap (firing out or stepping along the line a
  run, setting back a pass), the
  quarterback's drop, and the backs lined up in the backfield inside the tackles (a back coming
  downhill through the quarterback is a give; a receiver off the line out wide is only running a
  route). A deep zone's area is the ground its man's legs cover while a deep ball is in the air:
  a receiver is in it when he can get to where the receiver will be as a throw to him now comes
  down. A deep zone plays the man in its area who would get on top of it first and stays
  deeper than him, never under its landmark before the ball is thrown; with nobody in its area
  it keeps its depth and leans with the passer's eyes. Checked by: `a deep zone's area is the
  ground his legs cover in a deep ball's flight, and with nobody in it he leans with the passer's
  eyes`. A zone on the outside of the field (a deep third or half, the curl to the flat, the
  flat) runs from its landmark out to the sideline. Men playing off the backside end's read of
  the mesh go by what they see him do. A defender reads a mesh or a fake from the quarterback and
  the back as he sees them, never from what the offense means to do: a fake looks like the give
  until he sees the quarterback keep the ball, and a play action's back still has it to him for
  his reaction and as much of the fake as he doesn't read through. A passer who keeps the ball
  in his hands with no back left to give it to (the fake over, the back past him) reads as pass
  to a defender who sees it, as a keep does. An underneath zone defender
  takes a read step before he drops, holding his depth and shuffling with the backfield's flow
  until his keys show him run or pass. What a man sees of another's body (the move he is in,
  his facing, whether he has turned for the ball) is as old as his reaction, like where he is.
  A carrier misjudges the room on each lane or way he reads by his vision, and holds that
  misjudgment until a different man is the one who would close it. A read end's eyes on the
  quarterback's pull are as slow as he is tired.
  A chaser short of the carrier meets him where he is going; one deep of him takes a spot that
  beats both the carrier's turn for the goal and his run the way he is going (goal side and
  outside of him), judging the carrier's pace as well as his pursuit lets him (with no spot on
  the carrier's run he can get to first, the one he comes nearest, never back to his own goal
  line); either spot is where his arms get on the man, a wrap's lineup and his arm off him, the
  same reach every read of a tackler closing on a carrier uses, and the last man keeps over the top until the carrier is too close for any cushion to
  keep him off, then attacks his near hip like anyone else. Cover men keep the cushion that
  the receiver eats while they see him go, flip their hips and build from backpedal pace to his
  speed (as far as the field lets him run), turn and run once he is that close, and once turned
  and running deep with him keep only the ground that run loses from the pace they have (they
  stay turned while he comes on, not squared up to backpedal again), so they run in phase with
  him rather than that whole cushion ahead (`a cover man turned and running deep with his man
  keeps only what his run loses, not his backpedal cushion`). The passer pictures a man cover
  man on his man the same way: on to his spot as he goes with the man, never standing for it
  to come to him, as far off the man then as his cushion keeps him, and with the cushion of how
  he is going then (`a passer's picture of a man on a man runs him with his spot as the play's
  goWith does, never standing for it to come to him`), and the passer
  pictures a deep zone man staying on top of a route in his area; the passer leads a
  receiver away from the defender who gets nearest the ball while it is in the air. On a screen
  the passer finishes his drop and takes the rushers his line lets go as the bait the ball goes
  over, not as his pocket giving way, while his eyes are on the man it goes to; he weighs each
  kind of throw (bullet, touch) with the immediate space that its timing leaves at the catch,
  accounting for the rush as it closes. On a run-pass option he reads his key at the mesh: when it shows run he
  hands it off, and when it crashes on the run he pulls it and throws if he finds a read worth
  more than the down handed off (a box count before the snap, the same check for when the ball is
  in his hands), handing it off when he finds none; a pulled ball goes out on rhythm as he sets.
  The key's race is against the quick line a throw in behind him goes on, not a lofted one. A
  run-pass option with a throw past the line has its spare receivers run routes (the concept's
  own); they block only when every throw in it is caught behind the line (a bubble, a now),
  since a receiver blocking past the line before a pass that crosses it is interference on the
  offense. Every read of when a throw can be there (a route there to throw on, a screen set up,
  a half's last snap) times the quickest line he has, so whatever kind he throws meets the man
  where the read said; whether a man is too close to catch it times the softest he can put it
  on him. Checked by: `a run-pass option's key read races the throw's quick line, and its
  receivers run routes when it goes past the line`. A
  rusher squares
  up to a blocker he sees coming at him or set to take him, never to a back or receiver going by.
- In live football the line blocks by gap rules: a down block takes the man in the gap inside,
  then the man on him, then the man on the next lineman inside, then climbs (a protector counts
  a man as rushing by his own eyes: near the line closing on the passer, or not once he drops
  away or is off the line, and otherwise as the line's call before the snap had him; a back or a
  blocker passes a man only when he sees a teammate on him); a center blocking
  back takes the gap behind him, then the man on him; the backside tackle beside a puller takes
  the gap the puller leaves before he hinges. On a reach the play-side man takes the first man
  outside him out to the next blocker's man, or anyone outside him when nobody blocks past him,
  before the man on him or climbing; a puller passes a man a teammate is already on (a center's
  back-block) instead of stopping on him. A man with the ball blocks nobody: a back who takes
  a handoff or a pitch lets go of any man he had. A man held in a tackle is nobody's block, and
  an option's pitch man is never pulled into one: a blocker running into him or a tackled man
  passes by. The passer on an option pitches only to a man who is free, not held in a block or a
  tackle, and a tackle made on the ball carrier ends once both men are out of it. A man in a run block or a
  kick's block gets off it the way a rusher gets off a pass block, with the move that fits him
  best (a long arm, a club, a rip, a swim, a spin) raced against the blocker's answer, once the
  blocker is in his way to where his job takes him (on a kick the ball coming down, then the man
  with it); a run defender before he sees where the ball goes plays his gap and works off only
  with the ball coming at him or the block already his. A man who gets off a block stays past every blocker he beat: none of
  them blocks him again until back in his way to where he is going (the ball carrier, or on a
  kick where the ball comes down). A blocker steers on his man as he sees him (a
  reaction late, like everyone), and once the two are locked up he feels him through his hands;
  he gives up on a man he sees has got by his shoulder. A punt's line (the snapper and the men
  beside him) punches its men and releases to cover once its man could no longer get to the ball
  off the punter's foot before it is gone, as the team knows its operation (the punter catches
  the snap, takes a jab step and a stride toward the line, and drops and kicks it on the last,
  still stepping through it: about two seconds from the snap to his foot); the shield behind it
  covers a reaction after the ball is off his foot. Each covers down his own lane, the one his spot
  across the formation puts him in (never off the field), so the coverage comes down spread and
  closes in together. A man on either side who hasn't yet seen the kick fielded stays on his kick
  job till he does; after it, one who hasn't picked up the man with the ball goes at the ball,
  his eyes on it, till he does. A returner reads his run against the cover on its lanes and his
  wall on its way back to its spots till he fields it (their own steps, their legs given), each
  cover man meeting a block where a man of the wall gets in his way and getting off it from
  there; a man holding up a gunner stays on him.
  The return team's front men get their hands on the line at the snap to hold it up, and peel
  back for the wall a reaction after the kick, letting go of their man; back at their spot they
  take the men who come. The punter drops the ball to his foot off the line he means by his
  accuracy (more on a wet ball, with a rusher in his face, and as he tires): a turned ball takes
  less of his swing and leaves higher or lower and off his line, so punts vary and a bad drop is
  a shank. Cover men pull up a yard off a returner
  going to the ball, in time to stop there, until it comes down. A tackler in reach of the man
  with the ball squares up for the tackle only with nobody of the carrier's between them; with
  one in the way he works round him at the carrier. On power the play-side guard with a man on his
  outside shoulder doubles him with the tackle; with a teammate outside blocking down on the man
  over the tackle, the tackle leaves him to that block and doubles the man inside with the guard.
  On counter the play-side guard takes a three technique on him and the center blocks back on
  the nose beside him. A blocker with nobody to his rule takes the free man who would get to the
  hole first, but never one across another lineman from him: that man is in the lineman's gaps. A back keyed on a puller paces himself to the pull as it is run: flat
  behind the line to the hole, gathered to turn, then up into it.
  A four-man front with a man shaded on the center's play side is a shade front: on zone the
  uncovered play-side guard and the center double him, the guard climbing to the play-side
  backer, and the back-side guard steps on his own zone. A back crossing the backfield before a
  handoff goes round the quarterback where he is and where he is stepping to for the mesh, and
  round the ball carrier, wide enough on his side to clear all of them.
  Checked by: `power against a five technique: the tight end blocks down on him and the tackle
  doubles the three technique with the guard`, `a nose shaded to the play side is a shade front:
  the uncovered guard and the center double him and the guard climbs to the play-side backer` and
  `a back coming out of the backfield before the handoff goes around where the quarterback is
  stepping to, and the handoff is made`, `a blocker with nobody to his rule never reaches across
  another lineman for a man in that man's gaps`, `counter against a three technique: the play-side guard
  takes him and the center blocks back on the nose, not across the formation` and `a back keyed
  on a puller paces to the pull: flat behind the line to the hole, then up into it`.
- In the live game the person steers one player on each side they control, and control goes
  with the ball: the side that gains it takes the new ball holder, the side that loses it takes
  its nearest player, and a picked defender stays picked until the ball changes hands. Scripted
  moments (the quarterback through the mesh, the inbounder before the inbound) play out as
  called.
  Checked by: `football: a person on offense starts at quarterback, the mesh still happens, and control goes with the ball`
  and `basketball: a pick on defense sticks until the ball changes hands`.
- In live football two equal men play each other the same way at any level: a hand fight, a
  rush move against a blocker, a carrier's move on a tackler, a passer's read of the coverage and
  a defender's pickup of the ball off the passer's arm are one man's read of the other, and each
  man's error in it is his skill against the other's, never his skill alone. What has no other
  man in it (a throw's or a kick's aim, hands on a ball) is the man's own. Each defender acts
  on his own read of run or pass and on the passer as he sees him (whether he still has the
  ball, where he is), and the back the defense runs down at the mesh is the one the bodies show
  running through it with the quarterback.
- In live football seven officials are on the field: the referee behind the passer on his arm
  side, the umpire a few yards past the line, one on each sideline at the line, one on each
  sideline twenty yards deep and one deep in the middle, each going with the ball at an
  official's run (the deep ones staying ahead of it, the referee and umpire trailing it). Each
  foul is judged by the best placed of them, as plainly as his distance from it, how far it is
  off what he is watching and the men standing in his line to it let him see it: before the
  snap and while the ball is behind the line the referee watches the passer, the umpire the
  middle of the line, the men on the line their side of it and the deep men the receivers in
  their part of the field; a pass in the air has the referee on the passer and the rest on the
  man it is thrown to; past the line, everyone watches the ball. He sees a foul fully within
  about 30 degrees of what he is watching and less out of the corner of his eye. The officials call false starts and offside at the snap, holding on a block a
  rusher has beaten (a blocker never holds on purpose: a beaten man's hand stays in the jersey
  only when he is slow to let go, as quick as his discipline lets him, checked by
  `a beaten blocker never holds on purpose: his hand stays on the man only when he is slow to let go`;
  the official calls
  a grab by the speed it took off the man, wherever he was, when it plainly restricted him: about
  two yards a second, the man turned or pulled up rather than slowed by a hand on him; he looks
  as it comes off, for all it took, checked by `a grab outside a block is looked at when it comes
  off, for all it took off the man, not on its first tick past him`), defensive holding on a beaten man in coverage (a cover man his man is getting away from,
  still in his reach before the throw, grabs him on purpose only when he reckons the man open
  where he is going costs his side more than the hold, and then only tugs him back to even), pass interference when a
  cover man ran into any man who could catch the pass early (the official judging who moved into
  whom, once for each run of contact, by how much it moved the man over all of it), not playing
  the ball, and offensive pass interference when the receiver ran into the cover man before he
  had picked up the ball (running his route through him; receivers stem round a man standing in
  their way) and the contact kept the cover man off a catch: off his own man, off the man the
  pass is going to, or off the ball he is playing once it is thrown, either one only past the line, on a forward pass that goes past it, and only
  until someone touches the pass; before the throw a man who could catch it who runs into a cover
  man on another man (a pick) or blocks a man more than a yard past the line is interference on
  the offense once the pass goes past the line; on a catchable throw he didn't
  come down with (on the ground, off his hands, picked off: whatever came of it), a personal foul or a
  face mask at the tackle, intentional grounding (in the tackle box a throw that lands with no
  eligible man near it, so a passer in the box throws it away quick and low at the feet of the
  nearest man ahead of him, where that man will be when it lands, never one level or behind,
  which would be a live backward pass;
  outside it a throw away that doesn't get back to the line), an illegal forward pass (thrown
  with his whole body past the line, or a second forward pass on a snap: five yards from where
  it was thrown and loss of down, a first down all the same from a spot at or past the line to
  gain), along with delay of game. A throw that goes level with or
  back from where it left the hand is a backward pass, as the official sees where it is going:
  live like a pitch (on the ground a loose ball either side can recover, out of bounds the
  passing side's where it went out, caught a run by the man who has it, never interference or
  an illegal forward pass). A rusher who hasn't yet seen the ball leave the passer's hand goes
  on through him as he would to take him down, and the official judges the hit as roughing or
  not by how late and how high it was. Each is
  what the official sees a body do: a lineman whose timing beats the ball really goes before
  it, and a set man of the offense moving is a false start as plainly as he went early (a
  lineman times his own count closely, a defender guessing the snap much less so: from the counts
  he has heard this offense snap on today (one killed by a man going early too), he aims his
  start as soon after the ball as he can without jumping it often (the further apart its counts
  have been, the later, and as far apart as any offense's until he has heard a few), and goes on the
  ball itself, a reaction after it moves, if that comes first; the first time an offense sets he
  has no count to time, and the snap never waits on him; a person's passer calls no count (the
  ball goes when they press), so against him the defenders go on the ball alone; every set man
  of the offense inside two yards of the widest lineman but the snapper goes on the count, so any
  of them can false start (the snapper's move is the snap), and men split out wide go on the ball; a punt's or a kick's snap is on the count
  too, with the same false starts and offside); a defender who went early
  is offside when his body is across the line as the ball goes (any defender across the neutral
  zone at the snap, whether he moved early or lined up there), and kills the play before the
  snap (five yards on) when he touches a man of the offense, has a free run at the passer, or
  the man across from him sees him come and flinches. A hold is a beaten blocker's hand left on
  the man: it pulls him back for as long as it stays on, after the block too, until the blocker
  lets go (as quickly as he gives up on the man), the man tears free or gets out of his reach, and the official watches it while it lasts. A
  hit at the head is judged by where it lands, a face mask or collar by the jolt of the pull; a
  tackler's one swing sets them all: his arms close, his hit lands and his high hand reaches off
  his aim by the same miss. A quarterback who
  slides gives himself up: the ball is dead where he starts it, and a hit after that is a late
  hit.
  Every foul is enforced by one table of yards,
  automatic first downs and loss of down. A foul before the snap is five yards and the down again.
  A live foul is enforced from where the snap started, or from the end of the run when it came
  during a run that ended past the line (the run after a catch is a run, for a foul after the
  catch); the offense's foul during a run, short of where the run ended, from where it happened,
  and its foul on a pass play from where the snap started, or from where it happened when that
  is behind it: offside five yards, holding ten,
  defensive holding ten (no automatic first down), offensive pass interference fifteen, defensive pass
  interference at the spot up to fifteen and a first down, never inside the two; half the
  distance when the yards are more. A personal foul, a face mask or a horse collar at the tackle
  is a live foul like any other: from the end of a run that ended past the line, from where the
  snap started otherwise, and a defense that fouled before it took the ball away can't keep it.
  Fouls on both sides offset and the down is played again, unless the defense fouled only after
  it took the ball away (clean hands): then it keeps the ball, the offense's fouls are declined
  and its own is walked off after the play. A foul after the whistle, or one after the ball
  changed hands, leaves the play standing and is walked off from where it left the ball, each in
  turn, with no choice: against the side without the ball its yards and a first down when the
  foul gives one, against the side with it its yards back with the down as it stands (a hold or
  a block in the back in a return from where it happened when that is behind the end of it).
  After the ball changes hands every live foul of a return is called: the blocks for the man
  bringing it back as well as the tackle on him, and a foul in the return of a pick or a fumble
  calls back the touchdown it ended in. A kick's return draws the same tackle fouls (a personal
  foul, a face mask, a horse collar) as a run. A defensive foul at
  the tackle of a touchdown (or roughing the passer on one) carries over to the try or the
  kickoff after it, the scoring side's choice: half the distance to the goal on a try it goes for
  two with, fifteen yards on the kickoff otherwise (and a scoring side's foul fifteen back on
  the kickoff); in overtime there is no kickoff to carry it to. A two-point try draws flags like any snap, and a roughed or run-into kicker on an
  extra point: a foul taken on a try has it tried again from where the foul leaves the ball, and
  a loss of down on a try is just the try failing. The staffs' tacklers draw them, never a
  person's. The ratings sim calls the same fouls at the same kind of moments. The other side
  accepts or declines it (a person chooses on screen, a staff takes whichever leaves it better off
  on points, field and possession, as that staff reckons them; with two or more flags on the same
  side, on a down or a kick, it takes the one that leaves it best off); fouls on both sides offset and the down is played again. A
  foul taken wipes the play off the stat sheet and counts in the team's penalties. A hold in the
  offense's own end zone is a safety. A live foul taken on a snap the half's clock ran out on
  gives one more down with no time on it, except the offense's own foul that costs it the down
  (an illegal forward pass, intentional grounding). In the last minute of either half, a foul
  taken on a scrimmage down that stopped a clock that would have kept going (running, or
  starting on the ready signal) gives the side that didn't commit it the 10-second runoff: ten
  seconds off the clock, which then starts on the ready signal, or no runoff and the clock waits
  for the snap. Declining the foul declines the runoff, and a runoff that takes the last seconds
  ends the half with no down owed. A person chooses on the flag's card; a staff takes it when
  the seconds off leave it better odds of winning than the time does.
  Checked by: `a flag: the play as it stood or the foul taken, and the staff picks the better one`
  and `a foul taken as the clock runs out gets one more down`.
- In live football a lineman under a person rushes with six moves, picked by the power or finesse
  button and the stick against his blocker: into him a bull rush or a swim, to a side a club or a
  speed rush around him, back a rip or a spin. Each move asks for its own skills against the
  blocker's (a bull rush power and size, a speed rush speed and the edge), and the same move twice
  on one snap is read. Every move off a block but the bull rush has to knock the blocker's hands
  off first, the spin included; only the spin goes back across a blocker on the move, so it is
  the counter to one who oversets. A staff's rusher wins with the move that fits him best; with
  none that gets him by in one go, he works the one likeliest to beat the hands, never one that
  can't land. A move takes the rusher only as far as his own legs carry him a tick at a time,
  never faster than he runs.
  Checked by: `six rush moves from two buttons and the stick, each the same roll on the ratings`,
  `a rusher with no move that gets him by in one go works the one likeliest to beat the hands, never one that cannot land`,
  `a rusher on a rush move moves once a tick, by his own legs: never faster than he can run`.
- In live football a staff calls a Hail Mary on the last snap from as far as its passer's arm
  puts the ball into the end zone: the longest his throw flies through the day's air, less his
  drop. A bigger arm, or thinner air, calls it from farther out. A passer's throwing range on the
  field is the same flight.
  Checked by: `a last-snap throw into the end zone goes from as far as the passer's own arm puts
  it there`.
- In live football on the game's last snap behind, from too far out for a Hail Mary, a staff
  calls the hook and lateral: a hook short with the back trailing it. Once the clock is out on
  the game's last play with his side behind, a staff's ball carrier the tackler would bring
  down pitches it back to the teammate trailing him with the most room (a pitch away, level or
  behind him, with the nearest man of theirs further from him than from himself), and the backs
  and receivers behind the ball trail the carrier a few yards behind and outside him for it,
  once he is running with it: while the passer still looks to throw, his men run their routes
  and block for him, so the back on the hook and lateral comes by the hook as it is caught.
  The play-by-play names the man it was pitched to. Checked by: `on the last play behind, the
  backs run their routes while the passer looks to throw: the trailer is there for the pitch`.
- In live football a gap scheme blocks as its rules read: a double team always has both men
  on it (a lineman his partner names in one doubles whatever his own rule against the front
  says), a puller wrapping through the hole has the play-side backer before the double team
  picks the next one inside, a down block takes the man in the gap inside him or on the next
  man inside, never the man over or outside him (that is the next man out's down block or the
  kick-out's), a kick-out counts past a man a down block already has (to the first man outside
  it, or with nobody there he turns up through the hole for whoever shows), and a lineman with
  nobody climbs to a backer within two gaps of his own, never a corner or a safety across the
  field. A puller gathers as he comes down the line, no faster across than he can plant out of
  by the hole, and rounds up into it from as far short as a curve at his speed takes.
  Checked by: `a double team's other half doubles, and the wrap has his backer before the double
  looks`, `a puller gathers and turns up in the hole instead of running past it`.
- In live football a punt is fielded only by the return men; a receiving man under one that is
  not his gets away from where it comes down, since a touch makes it the kicking team's ball.
  Checked by: `a short punt is the return men to field: the rest get away from it`.
- In live football a staff's passer goes on the hard count when he judges five free yards are
  worth more on this down than on a first and ten by more than his reckoning could be off, and
  the flags it draws are worth the risk of its own false start. Otherwise he cycles through the
  ordinary counts that fit the play clock by snap number. Checked by:
  `the count: the hard count when five free yards are worth it, else the counts in turn by the
  play's number, nothing learned from snaps gone by` and
  `the hard count is no roll: the same down calls the same count whatever the luck`.
- In live football two men who secure a ball in the same instant give it to the offense; a
  defender takes it only by pulling it from a man who had it first. Checked by:
  `a ball both men secure in the same instant is the offense’s catch`.
- In live football a rusher held up by a blocker fights an arm free onto a passer who walked
  into his reach only once his hands are set, as one of his moves, round the blocker's body and
  never through it. A blocker driven back into his passer meets him as any bodies do (the passer
  bumped by the blocker's weight and speed against his footing). Bodies that run into a man add
  up: his legs take up each bump only as fast as his plant does on that footing, so one bump he
  stands passes, and a body that keeps coming into him knocks him off his feet. Checked by:
  `a body that keeps running into a man knocks him off his feet; one bump of the same speed does not`.
  Teammates step round each other, but a man locked in a block can't: his feet are the block's.
  A lineman driven or riding a rusher's arc back into his own passer hits him like any body, so
  the passer loses his balance and can go down, a sack for the man who drove the lineman into him.
  Checked by: `a lineman locked in a block coming back into his own passer hits him and knocks him
  off balance; a free teammate steps around him`.
  The passer's sense of each
  block is the men as he sees and knows them, with no misread rolled on top. Checked by:
  `a rusher only fights an arm free onto the passer once his hands are set, on his move clock`
  and `the passer's feel for a block is the block as he sees it, with no roll on its odds`.
- In live football a passer keeps what he made of each read for when he is through his reads,
  and his look at his checkdown is a look like any other. Checked by:
  `the passer keeps what he made of each read for when he is through them` and
  `a checkdown look never leaves a worth no throw has in his memory`.
- In live football a chaser misjudges the way a carrier is running by his feel for pursuit, and
  takes his angle on that. Checked by:
  `a chaser's angle on a carrier is off by his misjudgment of the way the man is going`.
- In live football on the hook and lateral (the game's last play behind) the passer weighs the
  hook by how far the man trailing it gets after the pitch, the trailer runs under the hook, and
  the hook man pitches on the catch once the trailer has more room. Checked by:
  `on the hook and lateral the hook is pitched on the catch`.
- In live football no staff, however bold, goes for it on fourth down at its own 20 when the
  other side's staff would kick a field goal from there off a failed try; only late, with the clock leaving no
  other way to win, does it. Checked by:
  `4th and 1 at its own 20 punts for every staff, unless the clock leaves no other way`.
- In live football a staff kicks onside only when it is dire: behind, with fewer than two drives
  left in the game, or with fewer drives of its own left than the scores it needs. Then it always
  kicks onside, however far behind. Otherwise it never does, and the receiving staff expects none.
  Checked by: `a staff kicks onside only when it is behind late, never early or ahead`.
- In live football on a zone read the passer reads the key by the key's own call: the race the
  key plays the mesh by (he squeezes the dive when he has the back in a tackle's reach where the
  back's track crosses the line, the hole, before the back gets there) shows keep when he squeezes and give when he sits, by how much, read off only by
  the passer's reading. Every man playing off the read end plays off the end's own call, not off
  how his feet look. Each man reading the keep turns for
  it a reaction after it shows out of the mesh. On the give the back takes no lane where the
  read end will be by the time he gets there. Checked by:
  `on a zone read give the back takes no lane where the read end will be when he gets there` and
  `an option's key is given: the key's own call, crashing on the dive shows keep, sitting shows give`
  and `men playing off the end read his own call on the mesh, not his look`.
- In live football a pile drives forward or back according to the players' weight, footing, and
  leverage. Tacklers can join an existing hold at contact. A carrier who gets free can continue
  from the position and speed the contact left him with. Checked by:
  `a pile's law in closed form goes as far as the play's pile steps it` and
  `a live dive shares its loading and landing phases until the play resolves`.
- In live football a kick that goes out of bounds in the air is spotted where it crossed the
  sideline. Checked by: `a kick that goes out in the air is spotted where it crossed the sideline`.
- In live football a tackler who whiffs or loses his grip is out of the play while his whiff
  plays out on his body, and no longer. In the backfield the passer ends a fake once the back is
  by him or taken off his path, tosses once the back is running away from him, gives up the
  shovel once the back is held up or gone out of reach, and keeps at the mesh once the back is
  knocked off his track; no fixed clock decides any of these. Checked by:
  `a tackler who whiffs is out of it while the whiff plays out, and no longer` and
  `the passer on a fake ends it once the back is by him and going away`.
- In live football on every zone run a lineman left with nobody to block climbs at once to the
  backer his rule names, even one a double team only has its eyes on; the read end on a zone
  read decides squeeze or sit from the back's way to the line at the hole and keeps reading it through
  the ride (with a blocker locked on him or coming at him he takes him on and reads sit; squeezing, he goes round the men in his way his feet get him clear of, as any chaser does, and a man in his way he would have to take on means he isn't getting there first; his race read runs that same way, in the read and the play alike), and turns for a keep a reaction after it shows out of the mesh. The back leaves for the mesh paced by his blocks
  and by the quarterback getting there with the ball, and the play-action back sells the run till
  he is by the passer, whoever plays the passer (a person's passer included). Checked by:
  `on every zone run against every front, no lineman stands idle while a backer he could climb to is free`,
  `the read end decides squeeze or sit from the back's way to the line at the hole, and keeps reading`,
  `the squeezing end turns for a keep a reaction after it shows out of the mesh, never on a fixed count`
  and `a zone back leaves for the mesh paced by his blocks and the quarterback, on the count when they are made`.
- In live football every lockout (a blocker beaten or released, a climb off a double team, a
  grab, a muff, a shove), every hand reset in a block and every second look a man takes comes
  from that man: his reaction, his punch, the move his body is in. Checked by:
  `lockouts, hand fights and re-looks come from the man, never a fixed count`.
- In live football a pass rusher's move is answered by the blocker's reaction, none for a move he
  has seen that rep, and his hands come back by his own punch; a bull rush is the two men's
  drive and anchor by the same leverage as any contact. Protection pairs blockers and rushers by
  the time to get across into a rusher's lane, leaves over the rusher who would be on the passer
  least, and slides by the line's own split. Checked by:
  `a blocker answers a rush move he has seen with no reaction, and his hands come back by his own punch`,
  `a bull rush is weighed by the leverage any contact is: hands inside anchor the blocker` and
  `pass protection pairs men by the time to get across to a rusher, and slides by its own split`.
- In live football a pass blocker with nobody to block looks the rush over for a man every tick,
  for the man who comes free; one with a man looks again once a reaction, on the beat of his looks
  from the snap, and one whose man is gone looks at once. A blocker's beats, counts off the snap
  and holds go by the tick a read's picture has got to when it pictures him. Checked by:
  `a lineman with nobody to block looks for a man every tick, one with a man once a reaction, and at once when his man is gone`.
- In live football what a man's reads keep past a tick (what the passer last took in of each
  rush, block and pickup and goes by till he looks again, the coverage men's play as he pictured
  it, his spots to move to, who a man in the coverage takes a ball in the air to be meant for, and
  whose turn each read taken a share at a time is) goes with the state: a snap saved and
  restored, as a rollback does, plays on tick for tick as the one it was saved from. Checked by:
  `a rewind replays the same frames and the same event ids`.
- In live football a lineman with nobody to his rule takes the free man in the box he can get
  in front of before that man gets to the hole, the one who would be there first; on the veer a
  3 technique on the guard is his. A receiver's stalk takes the first man near him who can fill
  the run, at any depth. The man an option reads at the mesh, on either side, squeezes the dive
  or sits on the quarterback as the backside end does. Checked by:
  `on the veer the guard takes a 3 technique, and no lineman stands with nobody while a box man he can beat to the hole is free`,
  `a receiver's stalk takes the first man near him who can fill the run, at any depth` and
  `the man an option reads on the play side squeezes or sits on it, as the backside end does`.
- In live football a rush move plays out as long as the rusher's body takes to do it, a jam or a
  rusher's arm is fought again when his hands are back on, a delayed blitz waits on his read of
  the play, and a stunt loops a look after he gets off. Checked by:
  `rush moves, jams, blitz delays and stunts run on the bodies, never a fixed count`.
- In live football every pass rush move beats the blocker on one roll from the two ratings, the
  same chance for every move: about one in eighteen for an even matchup, and the rusher's pass
  rush over the blocker's pass block to the fourth power (ten points better about half again as
  likely), and more the longer the block has held him: twice as often two and a half seconds into
  the rep, three times by five. Nobody holds a man all day. A club, rip, swim, spin or speed rush that wins gets him off the block, unless the last
  man on him grabs him going by; a bull rush that wins only knocks the blocker back on his heels
  for the strike and a reaction, the pile going back about a step, and he gathers his hands
  before the next. With the moves alike he mixes them, going to the one he has shown least of
  late. Every roll looks at how square the blocker is on the rusher's way (to the passer, or for
  a run defender to the ball): while the blocker's body is still across that way he gets the
  rating chance; past that, the further round him the rusher is the more often he wins, half way
  from there to by him (sixty degrees off his way) about half the time, and by him every time. A run defender gets off a run block the same way,
  and an arm a defender fights free onto the passer or the ball carrier is the same roll on every
  man on him: there is no second, strike-against-grip way off a block. Every read of a block (the
  passer's feel of his protection, a runner's lane past a man a blocker meets) takes the roll as
  the play does, each try after the first that much more likely as the block wears on him.
  Checked by: `a read takes a block wearing on the man as the play's roll does: each try after the first more likely`. The rusher's pick of a move and the passer's picture of the rush read it the same way. A spin back across waits on the blocker's feet only as fast as he is
  going across the rusher's way, not while he backs straight off in his set, and the rusher has
  to stop his own way across first, so a spin gains only on a blocker going across faster than he
  is. Checked by:
  `every rush move wins on one roll from the ratings: a win gets him off the block, a bull win drives the man back a step`,
  `a rush roll looks at how square the blocker is on his way: the rating chance while his body is across it, by him every time`
  and `a rusher mixes his moves: of those that get him as far, the one he has shown least of late`.
- In live football a pass blocker a bull rush knocks back on his heels fights for the inside
  again with his punch once his feet are back under him: he feels the blow and the hands it took
  at once, one reaction, so his fight for the hands comes as soon as the rusher's next strike
  does, never a reaction behind it. Checked by:
  `a pass blocker a bull rush knocks back fights for his hands one reaction and a punch after the strike, as the rusher strikes again`.
- In live football a quarterback on a toss pitches once the back is running for the edge, from
  whatever depth the back set. A line reads its front from the men on the ball (a backer walked
  up off it is a man to block, not a lineman to read), and a combo man takes a man in the gap
  away from his partner only when that gap is his: on the play side, or behind him when the man
  there pulls out of it. Checked by:
  `on a toss the quarterback pitches it once the back is running for the edge, from any depth` and
  `a line reads its front from the men on the ball, and a zone combo leaves no man in its gaps for a blitzer behind it`.
- In live football a man a blocker is coming for, with no hands on him yet, is free on his run
  to a spot unless the blocker cuts him off on it first; only from that meeting has he a block to
  get off. A draw's line sets as for a pass and blocks its man once the ball is handed off; the
  quarterback looks down the field till he has to turn to the mesh, the back takes it as the rush
  gets up to the set, and a quarterback draw shows pass the same way before he runs. A passer
  pictures a zone defender at the pace his body takes him with his eyes on the passer, and a
  ball comes at a catcher's hands at its speed less his own along its way. Checked by:
  `a back sees a man a blocker is coming for as free until the blocker cuts him off on his way, and no man as held by a blocker's walk to him`,
  `a draw sets and shows pass till the rush is up to the set, then hands it off; a quarterback draw shows it too` and
  `a passer pictures a zone man at the pace his body takes him with his eyes on the passer, and a ball comes at the hands at its speed less the catcher's`.
- In live football the passer counts the clock: to a side hurrying, an incompletion or a throw
  away is worth the stop it gives, and to a side running the clock out it costs. Checked by:
  `a hurrying side's passer counts the clock an incompletion stops, a side running it out the clock it loses`.
- In live football a ball carrier runs over a man he would come off the collision better than,
  from the side as well as in front, spins off one already into his tackle, and gives the arm
  to one still coming square from the side.
- In live football the end line is the defense's back wall: near the goal line the alignment is
  squeezed toward the line in proportion to the room left, no zone landmark or cushion goes
  past a step inside the end line (a deep man stops giving ground there), no route runs past
  it, and nobody chasing the ball runs out the back of an end zone. Checked by: `near the goal
  line the defense and the routes keep inside the end line`.
- In live football a broken play has a scramble drill: once the passer leaves his set on the
  move with the ball still in his hands behind the line, every man out on a route, sitting down
  in it or still running it, breaks off to open grass. A deep man works back toward the passer,
  a short one climbs, one behind the line gets out past it, and each goes across toward the
  side the passer is going, inside the sideline and the end line, squaring up to him once
  he is near his spot. He keeps that spot until the passer turns back the other way. The
  passer's picture of where each man will be runs that same drill on the man's own legs.
  Checked by: `on a broken play the receivers break off to open grass, and the passer sees them
  run there`.
- In live football a squeezed passer steps up as far as a step behind the deepest of his
  linemen still ahead of him in his way up; a lineman carried back beside or behind him is no
  wall in front of him, so a rush ridden past his edges never sends him deeper. Checked by: `a
  squeezed passer steps up past linemen carried back beside him, never back behind them`.
- In live football before the half an offense hurries when its own pace leaves it too few snaps
  (its timeouts saving the time between some) to get to the end zone, so every second is snaps
  toward its field goal range and on; with no way into range in the time left it runs it out,
  and with time to spare it keeps its pace. A runoff that would take the half's last seconds the
  side with the ball turns down and the other side takes, whoever leads.
  Checked by: `before the half an offense hurries when the seconds are what get it to points,
  and keeps its pace with time to spare`.
- In live football a staff takes the 10-second runoff when the seconds off the clock leave it
  better odds of winning than the time does, so an offense ahead keeps the time for its last
  shot before the half. Checked by: `an offense ahead keeps the seconds a runoff would take when
  they are its last shot of the half`.
- In live football the receiving staff's kick return is drawn from the mix that answers the
  kicking units that look alike on its film, each side answering the other's mix round after
  round; where one return is best against every kick it sends that one every time. Checked by:
  `the return staff draws its punt return from the even game on its film, not one call every
  time`.
- In live football a defender reads a pass in the air as meant for the man whose hands he
  reckons get to it first, on that man's own legs and catch from where he sees him going. Playing
  it through a receiver's hands he times his run to the hands closing and comes at the catch
  from the man's side, so on a deep ball he is on the man as his hands go out, not run on past
  him or reaching through his back. Checked by: `a cover man on a deep receiver is on him when
  his hands go out for it, not run on past him`.
- In live football a defender who reads that nobody can get to a ball in the air (overthrown,
  or knocked off its line), himself included, keeps on to where he reads it coming down, in
  case he misjudged it or a man gets to it after all: a man in coverage at the pace that has him
  there as it lands, a rusher at a jog. One going out of bounds he pulls up on.
- In live football after the whistle the men near the ball pull up where they are; the men well
  away from it head for their own huddle off the new spot (the side with the ball behind it, the
  other beyond it), keeping to their side of the field, not onto the ball.
- In live football a snap with a huddle (one whose time to the line has room for the clap and
  the jog out; a hurry-up has none and starts at the line) breaks a second after the call is in,
  whatever that time is: the seconds to the line are the clock's runoff, reckoned apart from
  what the huddle shows. Every man then jogs to his spot at a normal jog, one steady gait facing
  the way he goes (never a side step or a backpedal on the way, so no clip flips tick to tick),
  teammates weaving past each other, and slows to a stop on it, turns to face as he lines up and
  plants into his stance. The play clock runs through what the huddle shows, so at the line it
  reads what it would have. Checked by: `a huddle breaks a second after the call is in, and
  every man jogs out on one steady jog, then slows, turns and plants into his stance`.
- In live football a ball carrier in the open weighs thirteen ways, 15° apart, from straight up
  the field round to flat across it either side, each by the yards it makes before the first man gets to him, so a run strung
  out to the sideline is his when nothing up the field is open; a back at the line weighs the
  lanes round his aim point and every opening the bodies there leave him, a gap as wide as he is
  between two of them or round the end men (the bounce).
- In live football a carrier taken down brings the ball into his arm by the hit, wherever his
  catch left it (two hands high included), and covers it on the ground till he gets up. Checked by:
  `a carrier taken down has the ball in his arm by the hit and covered on the ground by the end, wherever his catch left it`.
- In live football a staff's ball carrier picks his move from what he reads of the tackler (his
  build as it shows, a usual starter's strength): in front, one he would come off the collision
  better than (sizes, strength and pads) he runs through; otherwise he puts a move on a man only
  when he reads the man would bring him down and there is room past him (the next man not on him
  before the move is done), else he covers the ball and runs through the contact. The move: one
  closing too fast to follow a cut gets the juke, one coming under control the spin once he
  shows he has committed to the tackle (square and balanced before that, he gets no move); from the
  side, one too fast to follow gets the cut away and one under control the stiff arm. A man
  diving at his legs he hurdles only when his spring has him clear of the dive by the time it
  gets to him as he sees it, the man would bring him down otherwise and there is room past him;
  a hurdle is half a second in the air, as high as his spring takes him, and a dive goes under a
  man that high. A
  spin slips only the arms a tackler's momentum carries on; one coming under control wraps him.
  A big hit is a collision that alone takes the carrier off his feet. A man braces for contact he
  sees coming, so a bump he sees costs him less of his balance than one from where he isn't
  looking.
- In live football a defender keying the backfield reads a quarterback dropping away from the
  line as pass, whatever the back does, so a deep safety stays deep on a dropback. Before the
  snap the offense reads a man down in a stance as coming and a standing man for what he is
  really called to do, wrong as often as the passer can't read his disguise (one he can't read at
  all is a coin flip). Once the passer has seen a man play a reaction out of the snap he has the
  man's job as it is (coming, on a receiver, or in his zone), right as often as he reads that
  man's disguise; read wrong, the man is only a man dropping to the landmark his drop takes him
  to. A receiver reads man or zone the same way, off the coverage itself. A front defender reads
  a run's side key by key: a lineman pulling off any block, then the back's track, then the
  line's step (a lineman fighting his man across the line shows nothing), and only a pull or the
  back's track turns a read he has made. A protection counts as a rusher every man it read
  coming, till its eyes show it otherwise, and a back picks him up. A running back's screen, a slip screen and a middle screen are set from the line
  of scrimmage (a couple of yards behind it), not from behind the quarterback. A tackle is
  credited to the man whose arms held the carrier, not the last man to join the pile. A cover
  man beaten to the ball who grabs his man is pass interference only when the pass could have
  reached the man's hands, judged when the pass ends like contact before it gets there. A man in
  motion still coming toward the line as the ball goes is illegal motion as plainly as the crew
  sees him coming, and a staff's snap waits until he is no longer plainly coming.
- In live football the second man in on a carrier someone already holds goes for the ball when
  it shows on his side of the man, a staff's man as every defense coaches it and a person when he
  asks. A screen's back opens his shoulders to the passer as he pulls up at his spot, and the
  passer throws a screen to a back turned to him, or to the spot the back pulls up on once a ball
  thrown then gets there no sooner than he does; with the rush about to get to him first he
  throws it away. The back pulls up short of his spot, and the passer dumps it to a back not yet
  set, only once a man would be on the passer within a reaction and a windup, the same time the
  screen's line lets its men go to. A defender reads a mesh only from a quarterback holding the ball out to the
  back. A receiver who can't get round a defender in his way at his pace eases up and goes round
  him rather than run his route through him; a defender backing off in front of him is closed on
  only at the difference in their speeds, so the receiver keeps running at him and the defender
  has to turn and run. The kicker and the holder are protected only while
  they get their feet back under them after the kick; a returner who runs into a punter in
  coverage draws nothing. A hands team keeps its two up backs and its returner back over the top
  of the front eight, a man on a return who sees a free kick coming down short of him goes and
  gets it rather than drop back to block, and a returner waving for a fair catch keeps his feet
  getting him under the ball. A receiving staff picks the return that holds up best against whichever kick from that
  look would hurt it most.
- In live football a lineman goes with the ball on the count he knows, no sooner than his own
  timing lets him without jumping it more than about once in sixty starts: with it at home, a
  little after it on a silent count on the road (the start a crowd costs a line). Only a hard
  count draws the offense's own men early: in its barked beats before the ball, a man who loses
  his place by half a beat (by his discipline, and a third worse when a crowd drowns the count
  out) goes on the wrong one, a false start the crew sees as he fires out, which kills the snap
  there. A plain cadence, crowd or not, draws none of them. Checked by:
  `an offensive lineman goes early only on a hard count: a plain cadence, crowd or not, draws none of his line`. A man early by his timing alone is early by a
  hair, too little for an official's eye: two motions less than about a twentieth of a second
  apart look like one. A down lineman keyed on the ball takes a beat of the cadence for it as
  plainly as it looks like the ball going: a plain beat hardly ever, a hard count (barked with a
  jerk of the head, the better the passer's cadence the more) sometimes, a crowd drowning it out
  never; he goes a reaction later, and is offside as any man who went early.
- In live football the staff's passer throws only to a man his eyes are on (the throw to him
  pictured within a reaction): a better throw to a man he last looked at a while ago turns
  his eyes to that man first. He throws the kind of throw he chose it on. Before he throws it away
  with the pocket going he takes one look at the nearest man in his eyes he hasn't weighed, when
  the rush leaves him that look and the windup. On a screen the line leads, the back who sees a
  man coming free at his passer before he gets to his spot pulls up where he is and turns for
  the dump; a man sitting down in a route or at a screen's spot is thrown to where his feet take
  him as he pulls up, not where he will end up. A screen's back waits on his spot.
- In live football a defender sheds a screen's lineman only out of a block he is really in, and
  the passer on a screen looks downfield until his screen man is set. The passer weighs each man
  as he last pictured him against the rush as it is now, coming back to him once a reaction, and
  pictures the one throw he would put on a man. A man in a block with one of the line is
  rushing; otherwise a protector (and a receiver deciding whom he works against) has the line's
  call until his reaction out of the snap has gone by, then each man's real job, coming or not,
  right as often as he reads that man (drawn once before the snap; read wrong, the other way, for
  only as long as a disguise holds him). A rusher's job is coming only while his own play keeps
  him on the rush: once he sees the ball thrown, bites on a pump fake, sees it loose or plays the
  run, he is read as not coming.
  Whether a tackle holds is read on the tackle's own meeting: the tackle the tackler would go
  into, the collision, where his arms close (a cut he hasn't seen yet, a stiff arm, a spin, a big
  hit) and the hold itself, over the spread of his swing. The tackler meets the man as the play
  brings him in: from in his reach, squared up to the tackle's lineup (`a read of a tackle has
  the tackler square up as the play does before he goes into it`) and going into it once he is
  in a wrap's lineup and his arm of the man, closing no faster than his plant stops him at the
  tackle's lineup, braked from what he brought (so a head-on meeting is a hard one), then his
  legs into the tackle's own lineup on the man (head on for a hit, at the side for a side
  tackle), turning to it as fast as he turns, his run across that line coming off as his plant
  takes it; a man whose lineup on the man will be behind him (a head-on hit, the man running into
  him) is still coming at the man when they hit, his plant not yet having stopped what he brought
  (`a read of a head-on tackle has the tackler still coming at the carrier when they hit, as the
  play has him`; the legs law's speed at a spot is along the way to it, less than none while he is
  still going away from it). The man with the ball meets him going as he is now, turned onto the way the read
  weighs only as far as his plant and his turn take him by then (`a read of a tackle has the
  carrier going as he is now, turned onto his way only as his legs turn him`). A man on him within the tick, or in his tackle already, goes into it from where he
  is, as he is, and the man with the ball keeps his own facing. A tackle from behind or level
  with him, closing no faster than he runs, holds as often as the swing lets it: only a dive under
  a man in the air has no hold to share. A run read has every man the runner runs into between
  two of its spots, where the step first comes into his reach. Big men pick up big men down the line in
  order, and the backs take the rushers left over. The passer sets his feet for a hot throw only
  when more rushers are loose than he has protectors, or one has nobody between him and the
  passer; after a screen goes the screen is the read. A passer slides only with a tackler about
  to reach him, and a carrier dives forward only when the dive gets him there past the man coming
  and with no body in the lane. A hit at a defenseless man's head is targeting: fifteen yards, an
  automatic first down, and the man who threw it is ejected and plays no more of the game.
- In live football the passer reckons a rusher's move the way the hand fight goes: any move that
  wins its roll has him by, and a bull rush gets him nowhere round (it drives the blocker back a
  step). A tackler's arms reach a carrier beside him as well as in front, turning into him as
  the tackle comes together, and a chaser who isn't gaining on the carrier dives at his legs. A
  runner and a kick returner look at their run all the way to the goal line. On a screen the
  line leads, the passer waits on its man while he sells his block and sets up, and throws to
  him or nobody while he is up. A tunnel screen is caught a few yards outside its tackle and set
  there. A receiver catches a ball coming in flat from behind (a bubble, a swing) turned to it;
  only a ball dropping in from above his shoulder is caught over the shoulder.
- In live football a pile a rusher walks his blocker back in is on the passer only once the
  passer is in the reach of the arm the rusher fights round his blocker, the way the play gets a
  man off a block onto him. Short of that it is still a block, however close it is.
- In live football, with the pocket going the passer has no time to wait on a route to come
  open: he weighs a throw now to every man where he will be when it gets there, his read or not
  and still in his stem or not (the hot throw to where a blitzer came from), and throws it away
  only when none of them beats that. A lineman helping on a double team comes off it for a man
  coming free at his gap. A back in protection takes the men off the ball the line leaves him,
  the inside one first, and a man on the ball only when nobody has him; he releases only once
  every one of his men has shown him he isn't coming. Protectors judge who is rushing by their
  own eyes: a man closing on the passer is coming, one moving off elsewhere isn't, and one still
  in his stance on the ball hasn't shown either way. A route whose last leg runs at least as far
  across the field as up it (a slant, a dig, a drag) ends in the grass a few yards past its end;
  only a route going on up the field keeps going. An onside kick popped up is fielded by the
  receiving man who can get under it first, not the deep returner.
- In live football the ball past a blocked man is measured the way the man with it is going, so
  blocks on a kick return, an interception or a fumble return hold as they do on a run. A squib
  kick comes down short of the return's second line and skips on into it. The passer reckons a
  defender who will be on the ball's path before it with time to turn and set as a man who
  catches it in front, and a ball high enough that a defender beside or in front of the man has
  to go up for it as his catch. A rusher's hand move gets him by only once his hips gain half a
  man on the blocker, whose feet slide with him as soon as he feels it.
  A passer with a clean pocket throws the best throw he has rather than wait on the same throw
  later. A half-the-distance flag says the yards it walks off.
- In live football a man stepping round bodies on the ground has his run turned along them,
  never added to: he keeps the pace he had, so men down on both sides of him can't spin him up.
  A diving tackler leaves the ground with the run he had and his spring aimed at the man he
  dives for, so a dive across a man's path doesn't swing his whole run at him. A quarterback
  under center stays in at his center from the set to the snap rather than being nudged off
  him, and the men in a tackle get up off each other at the whistle instead of being thrown
  apart. Checked by: `a man stepping round bodies on the ground keeps his pace, never gains it`,
  `a dive leaves the ground with the run he had and his spring at the man on top of it` and `a
  quarterback under center stays in at his center through the set, and a tackle gets up off
  itself at the whistle`.
- In live football the passer pictures a zone defender by the defender's own zone rules: in the
  zone he reads him dropping to, and when that is the zone the man plays, by the man's own call
  in it (its side, his keys, his match rules and the receiver he is keeping to). Deep, the man
  he plays is the one who gets on top of him soonest, anyone his legs reach in a deep ball's
  flight counted; underneath, the first of his keys in his area, else the nearest. A receiver
  his match rules carry he is pictured on, and an underneath man still taking his read step
  holds through it till he would call run or pass, by what his keys show him now. Checked by: `a passer's picture of a zone man plays the man's own zone
  rules`.
- In live football the passer's picture of a throw starts where the ball really leaves his hand:
  his throwing hand at the release, facing the man he throws to, from where his legs have him
  by then (set, planting and pulling up as his windup has him; on the run, carried on his way),
  on the tick it really leaves (the release of the motion he throws with, set or on the run).
  Its flight is the ball's own, on the one law of a ball in the air. A cover man's own eye error
  on the ball's flight (wider the farther off it is, closing as it comes down) is in the
  passer's read of him, and a man setting in the lane in front of the receiver judges it once,
  as he breaks, counting his time watching the ball from when he saw it thrown. A receiver who
  picked a high or laid-out catch on a first, far-off read of the ball looks again as it comes
  in. A cover man the passer last saw a while ago is pictured played on from that look over the
  time since, by his own coverage (on a man, by the gap he had on him then and the ground the
  man has really gained), never standing where he was seen. Checked by: `the passer pictures
  the ball out of his hand where and when it leaves it, and on its own flight`, `a corner in
  front of the receiver who gets there first goes up for it, or turns to it in time` and `a
  passer pictures a cover man he last saw a while ago played on from that look, not standing
  where he saw him`.
- In live football every read that pictures another man or the ball is held against what
  really happened over the AI game's whole book: where a man on a route, in coverage or on his
  way will be; how a man sees another now; where his eyes have the ball in the air; when a free
  rusher gets to the passer and when a chaser meets the man he chases; a man's odds of getting
  off his block; a throw's odds, window, flight, release and each defender's room on it; a
  kick's hang and landing, when the foot meets the ball and when the snap gets there. A kind of
  read fails the game when its mean miss is past its margin (half a yard, 0.15 seconds, or one
  call in ten) and three standard errors out over at least eight snaps; each kind is held on its
  own, never skipped for another check. Checked by: `every read that pictures another man or the
  ball matches what really happened, over the whole game`.
- In live football the catch point is a rated matchup: a cover man on the receiver as the ball
  gets to the receiver's hands (in his arm's reach, on the man or at the ball) wins it on his
  ball skills against the receiver's contested catching. Equal men with the ball in the
  defender's eyes are a coin flip, and with his back to it (timing his hand off the receiver's)
  half the odds, one in three; every 30 rating points between them doubles or halves the odds.
  Won, the ball comes out (jarred loose in the receiver's hands, or knocked off the defender's
  hand), and a defender playing the ball picks it when his own hands have it clean. Lost, it is
  the receiver's to catch with his own hands. A hand on the receiver's arms before the ball is
  still contact for the officials. The passer weighs the same odds on a contested throw.
  Checked by: `the catch point is rated: ball skills against contested catching, the same in the
  read` and `a cover man on the receiver at the catch point gets his hands to some deep balls`.
  A loose ball bounces on along the ground until somebody falls on it; men going for it run at it
  flat out, and a man already on the ground or going down in a tackle covers it if it is within
  his arm's reach. A pass rusher the passer sees coming slowly is reckoned at the pace he shows,
  and one standing still isn't coming. A receiver sitting down in his route, turned to his
  passer, has his hands ready for the ball from when he sat, not only from when he sees it
  thrown. When another man of the offense picks up a fumble and runs with it, the man who lost it
  is credited to where it came out and the rest of the run is the other man's, and the
  play-by-play says so.
- In live football a passer throws hot on his first step back only to a man he sees coming
  free with nobody to pick him up and on him before the drop is done; more men up than blockers
  before the snap is only the threat, and a screen's line letting its men go is never a reason.
  A route that finishes straight up the field (a go, a seam, a fade, the go of a switch release
  or a double move) is there to throw once he is on that last leg and deep enough that the ball
  meets him at its depth, not the moment he turns up the field. A ball to a man running across or
  back toward the throw is aimed at his hands out in front of him, and led only as far as he can
  get to it once he picks it up. A defender who watched the ball into a catcher's hands has him
  as the catch happens. A screen's line lets its men go so the first of them gets to the passer
  no sooner than the ball can be out to the screen and two of the passer's read spreads after
  that, so the throw is out clean; a line that would need longer to get out in front is late to
  lead it, never early letting the rush go. The ball can be out once the screen's man is set up
  and the screen is sold: each man let go is by the lineman who had him, who steps aside off the
  man's way to the passer till he is. The passer throws it only then (or dumps it with a man
  about to be on him), so the rush is never still at the line when the ball goes over it. Once
  its man's route is down to the time the sell takes, holding on gains nothing and the line lets
  go then. With nobody coming it lets go early
  enough that the first of them is out in front of the screen by the time it is set up; the time
  out for a lineman still letting his man by counts that wait, all given on the men's own legs.
  They release down the line behind it before turning up the field. Checked by: `a screen's line lets its men go so the
  rush gets there after the throw is out clean, never early for its own way out`. Each of them lets go only once he has had his hands on his man,
  and a man who got off him with a move has had them on him: the screen still goes. A man with his hands on a rusher holds him however the two have
  turned, and the passer reckons a man held when last seen as still held. A rusher a blocker is
  only coming at isn't slowed by him. A man busy in a block or a move when the ball comes loose
  carries on with it, and a dive at a loose ball keeps going to it. A ball that comes loose
  straight down still tumbles off the turf on its first hop. A backward pass nobody catches is
  called a loose ball in the play-by-play, not a fumble.
- In live football a bull rush that wins its roll puts the pass blocker on his heels over the
  strike and his reaction, with no anchor, so the pile goes back about a step; a passer's read of
  the bull is that step, over the strike and the blocker's reaction. A blocker off his heels counts as set for the
  next strike, however much ground the last one is still taking off him. Checked by:
  `a bull rush counts the rusher's hands inside, and one that wins drives the blocker back on his heels till his feet are back`.
- In live football a back given the check-release on a dropback protects first: he takes the
  man who comes on his side and stays on him, and goes out for the checkdown only once nobody
  is coming. Checked by:
  `a back on a check-release takes the rusher who comes on his side and stays on him`.
- In live football a man already into his hit on a live runner when the whistle blows (the
  runner going down, out or sliding just before he gets there), too soon to have pulled up from
  it, draws no flag: it was a tackle on a live runner, not a hit on a man down. A hit he had the
  time to pull up from is judged as a late hit, or targeting where it lands high. Checked by:
  `a pursuer already into his hit on a live runner as the whistle blows draws no flag`.
- In live football a nose in the center's hands at the snap blocks his body, not his snap: the
  center's snap plays out under the block and the ball still goes back to the passer, so the
  center is never the ball carrier and nobody can tackle him for it. Checked by:
  `a nose on the center at the snap takes his body, not the snap: the ball still goes back`.
- In live football a passer knows his protection: a rusher he hasn't looked at since the snap
  is pictured with the lineman who has him picking him up by that lineman's own play, never as
  a free man already on him. A drop with every rusher blocked doesn't end in a throw away.
  Checked by: `a passer who hasn't felt a block yet pictures its protector picking the man up`.
- In live football a tackle on a dropback kicks a couple of steps back, his set, and walls his
  man from there, whoever is coming: he never backs on toward the passer's depth to meet a wide
  rusher on his way, which opens the gap inside him. Checked by:
  `a tackle on a dropback kicks a couple of steps back and walls the edge from there, never back toward the passer`.
- In live football a passer throws it away only once the pocket is going (a man on him inside
  his leads). With the pocket holding he stays in it, and once he is through his reads each
  receiver whose route is run out (sat down in it, or past its last leg) breaks off into the scramble drill to get open
  again (up, back or across), as they do when he is on the move; a man still running his route
  (a go up the field) keeps on with it. Checked by:
  `a passer throws it away only with the pocket going, and through his reads in a clean pocket his men with their routes run work back open`.
- In football the coaches' answer for a fake punt or field goal that is stopped is no gain or a
  loss of three, never a yard. Checked by:
  `a fake that is stopped gains nothing or loses: a fourth and one is no sure thing`.
- In football a side ahead late kneels only when the kneels on every down left run the clock
  out themselves (the other side's timeouts counted). Otherwise it runs the ball, however big the
  lead. Checked by:
  `a side ahead late kneels only on the last drive, when the kneels run the clock out`.
- In football a side behind in the fourth quarter with the clock in the game plays every snap to
  score, however far behind it is: no huddle, throws only, its timeouts on offense and on
  defense to save the seconds, a spike when it must, never a punt, a field goal only when it is
  one of the scores it needs (a score fewer still to get after it) and its kicker makes it at
  least as often as the offense makes the line to gain, and onside kicks once only getting the
  ball back wins it. It never gives up because its odds of winning read as gone. Checked by:
  `behind late, a staff plays every snap to score however far behind it is`.
- In live football a tackle riding an edge rusher up his arc kicks back with him two steps (a
  yard and a half) and no further, two or three yards off the line: there the arc is over and the
  rusher has to beat him with a move. Checked by:
  `a tackle riding an edge rusher up his arc stops two steps off the line and holds there`.
- In football a foul by the side returning a pick, a fumble or a kick is walked off before its
  new series starts: first and ten from where the walk-off puts the ball. A dead-ball foul by
  an offense after its own first down still adds to the distance. Checked by:
  `a foul on the return after a pick starts the new series at first and ten from the walk-off`.
- In live football a hit on a defenseless man is targeting only where it lands: the hitter aims
  his shoulders at the man's chest, getting down to it as low as his pad level lets him (up off
  the ground if he left it), off his aim by his hit's own swing, against the man's neck at his
  posture (tall in his throw or his catch, low bent for a low ball,
  diving or down); the crew calls it, and a late hit, only as plainly as it sees it. A screen's
  lineman who lets his man go is free from that moment to block anybody but that man, the first
  man coming to the screen in his way on his way out. A ball knocked loose shoots out along its
  length the way the blow squeezes it, and a ball with little run left tumbles off its tip any
  way at all; a man on the ground gets to it only as fast as he can roll and reach. Set at the end
  of a deep drop (five steps under center, three in the gun, or more) the passer gathers with a
  hitch before the ball can come out, unless the pocket is going. A kick return's blockers set a
  few yards apart, never three shoulder to shoulder. A receiver going up for a contested ball
  pushes off only when a person asks for the aggressive catch, before it gets there, never after
  it is his; a receiver on his own fights for it with his hands, never an arm into the man. The passer's read of the
  coverage counts the men he has seen rush as out of it.
- In live football a lineman in a pass set always anchors: he stops the rusher coming at him as
  far as his legs push and never drives him back away from the passer. Once the pile is moving
  into him, or the rusher has his hands inside, his feet are sliding and hold only what sliding
  cleats grip, so a man who wins the hands walks him back. An edge rusher (one lined up outside
  the last man on the line) whose way to the passer runs into the outside blocker's body runs his
  arc up the field round that blocker as deep as the tackle kicks (two steps, never past the
  passer), the two going together as fast as
  the slower of the rusher's run and the blocker's kick slide, and turns in there; any other
  blocker on him lets him go to the outside man. A passer with an edge rusher level with him and
  nobody coming up the middle steps up into the pocket (checked by `the pocket holds its shape:
  the arc ends by the tackle's kick, only the man on the edge rides it, and the passer steps up`).
  On a dropback a tackle kicks a couple of steps back and walls his man from there. A screen's tackles set short at the line and don't kick back with the edge. A place kicker
  waits on his start till the holder has the ball, then takes his steps to his plant and swings
  once the ball is down. A receiver coming down from the air near a sideline or end line has the
  catch if his inside foot comes down in bounds; a man already standing with a foot on or past the
  line is out.
- In live football a defender sees the ball change hands (a handoff, a pitch, a keep, a catch)
  only once the man with it now is in his eyes or close enough to feel: a man with his back to
  it goes on with the man he had, and reacts a reaction after it comes into view. Checked by: `a
  defender sees the ball change hands only once the man with it is in his eyes or close enough to
  feel`.
- In live football a player's speed, first step and plant come from his ratings placed on what
  college bodies measure, slowest to quickest. His build is already in those ratings, so his
  weight and strength never scale them again, and the fastest rating is the fastest a college
  body runs. Checked by: `a man's ratings put him on what college bodies measure, his build and
  all: his weight and strength never scale his speed again`.
- Every number in the live football engine (the engine, the body, the contests and the value of
  a down) is worked out from the bodies, the field or the play's own code, or says where it comes
  from: the rulebook, a measured body or ball, the playbook, a rating's place on its scale, how a
  reckoning is worked out, or what the broadcast shows. Checked by: `the guard catches a new untagged number`, with a `no hand-picked numbers` test for each file.
- In live football a man reacts to a loose ball only once it is in his eyes (or close enough to
  feel, or it came out of his own hands): a lineman blocking with his back to a fumble behind him
  goes on blocking till it comes into view. A rusher who sees the pass thrown (he faces the
  passer) quits his rush and comes off his block: he runs the catch down only if his own legs
  get him to the man it is meant for, going on as he sees him going (a screen, a ball dropped
  off short in front of him), and otherwise follows the play at a jog. His blockers, their backs
  to the throw, don't know it is gone: they keep their sets, and the man who left them is gone
  from them till the ball comes down. Once the ball is caught, a blocker with no man he can get
  in front of follows the play at a jog. A man wrapped on the man with the
  ball, in a made tackle or the pile on him, can't be blocked off him. A man with the ball weighs
  stepping out of bounds by his own side's clock, not the snap's offense's, and only where going
  out stops it till the snap (the last two minutes of a half; before then it starts again on the
  ready signal and saves nothing): with his staff wanting it stopped (the way it sets its pace),
  a way to the sideline nobody gets to him on first is worth the seconds the stopped clock saves
  (a hurried snap's) at the yards a second his side has to make to score in the time left, and
  with his staff wanting it running it costs him that much. By the sideline he steps out ahead of
  a tackle only one he would likely go down to. A staff's offense takes between snaps the
  seconds its staff reckons on, getting to the line without a huddle when it hurries, and one
  that can't get its snap off before a running clock runs out (after any timeout it calls) has
  no snap: the period ends. A staff weighs the half's last snap and the spike on the clock as it
  will stand at the snap. A quarterback, a kicker and a punter are never spelled for breath.
  Every rule uses the one tackle box, five yards either side of the snap.
- In live football a man taken to the ground without the ball (a passer hit after his throw, a
  blocker cut down) gets up from it and is up: the tackle on him is over once he and the man who
  took him are on the ground. A rusher on the passer who hasn't seen the ball go finishes his hit,
  and the official judges it as roughing or nothing. A route's legs up the field run to their
  depth past the line of scrimmage, wherever the receiver lined up (a man off the ball runs a
  longer stem); a leg behind the line goes from where he lined up. A scrimmage snap, a punt and a
  field goal go from where the last play ended between the hashes (on the hash for a play that
  ended outside it); a kickoff, a try and the game's first snap go from the middle. A kick from
  the hash sees the uprights at an angle, so its window is narrower. A tackler closing on a man
  comes to balance by how well he judges the distance: the better tackler breaks down just in
  reach, a poor one overruns or pulls up short, by an error drawn each snap. In the gun the passer
  drops with his shoulders square to the field; under center he turns his hips to drop. At the
  snap the passer has the men he can't see where his eye placed them as they lined up, off by his
  reading of the field, until they come into his eyes again.
- In live football a defender reads a mesh only once he sees the ball held out to the back (a
  reaction after it is), not from a back stepping up beside a gun quarterback still catching the
  snap. A key that shows nothing (a quarterback standing still, a back running flat along the
  line) counts for nothing in his read, so a line firing out reads as a run as plainly as it
  looks. A man in man coverage plays his man, not a run fit, until he sees a runner with the
  ball. A man defender lines up on the man he draws in this formation, not where the call
  draws him against another. A pursuer squares up only while his slide gets him where he is
  going at the pace he needs; past that he opens his hips and runs. A cover man at the catch
  point times his swing off the receiver finding the ball, a reaction after it shows. The
  officials judge whom a pass was thrown to by where it came down, and the passer reads a
  defender's disguise from what shows of him. After a pick or a fumble the chasers run down the
  man they saw get the ball. A passer through his reads with the pocket holding looks at his
  checkdown before he takes off or throws it away.
- In live football a pass blocker works to his spot on a rusher no faster than he can stop on
  it, and his body stops on the rusher's: he never slides through a man standing still. A rusher
  picks the move that gets him somewhere against the man on him (round him, or for a bull rush
  the man driven back into the passer), and the passer reads which move is coming the same way.
  A receiver run into early is judged for interference whether or not his hands got to the ball.
  After a shift every man of the offense is set a full second before the snap; a snap sooner is
  an illegal shift, 5 yards. A beaten cover man grabs his man only when he sees the passer's
  eyes on him.
- In live football a pass blocker beaten by a move goes after the rusher at once and gets his
  hands back on as soon as his feet have him in front again. Half the distance to the goal is
  measured to the inch: from the 1 the ball goes to the half-yard line, and the inches past the
  yard line carry into the next snap. A field goal that comes down short in the field of play is
  a live kick like a punt: the receivers may field it and return it, and one none of them
  touches is theirs at the previous spot (or the 20) when it dies; one they touch and lose is
  anyone's. On a field goal a usual kicker would have to muscle, the defense keeps a man back at
  his goal line, who fields a short kick only when his run beats what letting it go leaves and
  his legs get him under it before it comes down; one he can't get to he leaves. The
  receivers see a kick come off the foot within their reaction. A runner's move is timed against
  the tackler's real skill. The official judges whether a man run into early could have reached
  the ball by a usual man's top speed, or the pace he saw him going when that was faster.
- In live football a two-point try is a play off the staff's sheet, each play weighed as two
  points or nothing: no kneel, spike, last-snap field goal or fourth-down choice on a try. In
  overtime a staff never punts, since the other side starts at the 25 whatever happens; it
  kicks or goes for it by the odds of winning each leaves. A defensive touchdown in overtime
  ends the game at once, with no try and no series for the side that scored. Contact by a cover man before the
  ball gets there is let off only when both men are going for the ball at once and he is not
  coming through the receiver's back; running through the man to the ball is interference.
- In live football a zone defender comes off his area to rally on a passer only once every man
  who could go out (up and not in a block) is past the line as he sees him. With his area empty
  he goes once no man out gets to its edge before he gets to the passer; with a man in it,
  nobody's legs are raced. A kick's pressure
  grows with how little time is left to answer it when it would tie or win, doubled when the
  kicker is iced. An ineligible man downfield, and a pick, are flagged only once the pass
  crosses the line. A defender is offside once his front is past the ball's front point. How
  early a lineman dares to go, and how often an offense uses its hard count, go by what five
  yards walked off are worth on that down, as each staff reckons downs.
  Checked by: `a zone defender rallies to the passer only once every man who could go out has
  shown his route`, `a zone defender's rally races the men's legs to his area only when it is
  empty, and comes out as racing them all does`.
- In live football a fair catch made in the receivers' own end zone is a touchback, and a punt
  returner lets every punt coming down inside his 10 go, his end zone included. An illegal
  formation is fewer than seven men on the line as the ball goes (flagged on the man set to be
  on it who is off it); a man meant to be off the line who sets up on it only covers the man
  outside him.
- In live football a loose ball on the ground is nobody's until a man has gathered it into his
  body (his reaction to it under him and the draw of his arms): till then every man who gets to
  it goes down on it with his hands on it, a man on his feet with his body over it and one on
  the ground at the end of his arm, and the strongest hands on it have it; a man who takes it
  from another has to gather it in himself. A man lays out for a loose ball only when the speed
  he carries into the dive gets him to it. Men on the ground are in the way of everyone on his
  feet: runners, pursuers and blockers go round them, and a runner reads a man down in a hole as
  filling it. A passer in the tackle box throws the ball away only where the rule lets him, at
  the feet of an eligible man ahead of him. On the last snap of a half, which no other snap can
  follow, a staff weighs each choice only by what it scores: the field goal on any down, a throw
  into the end zone from too far out for a play to get there, or its own calls at the end zone.
  On fourth down a staff goes for it only where it would still go at the low end of what its
  odds of making it could be, one standard error under the share its snaps there show, so a staff
  that has seen little of itself there goes only where even its doubt leaves going better.
  A staff goes for two after a touchdown only where it leaves better odds of winning than the
  kick: the try at the low end of what its snaps at the goal line could mean, the same doubt as
  on fourth down, and in the first half the half's end the deadline it is, the drives this half
  has left and then the second half's from its kickoff. Kickoffs, punts and every other choice a
  staff weighs by the odds of winning reckon the first half the same way.
  Checked by: `a staff goes for two only where the game asks it: the half its deadline, its own
  try odds doubted`.
- In live football a passer under pressure doesn't throw it away while a man he hasn't weighed
  could still be there: with the rush leaving him a look and the windup after it he looks first,
  and throws it away only once every man is weighed or the rush leaves no time for the look.
  A receiver runs from the catch at the speed he carried into it. A returner set under a
  kick starts from a stop. Teammates ahead of a runner block against defenders closing the
  running lane. The option read still uses the called track and the read defender's approach
  to the mesh. Blockers have their own calls and use those to get to the hole.
  Checked by: `under pressure he looks at a man he has not weighed before throwing it away, when
  the rush leaves him the look`.
- In live football a catch in the air over the goal line is a touchdown only once the man comes
  down in bounds with it: a ball caught in the air is not yet in his possession. A defender with
  the carrier running at him gathers by braking his own legs to the speed his plant can stop from
  in the room he has, not by a fixed slowdown, and keeps coming.
  Checked by: `a catch in the air over the goal line is a touchdown only once he comes down in
  bounds with it`, `a defender with the carrier running at him keeps coming: he brakes his own
  legs, not the man`.
- In live football a run's blockers take their men at the snap in the order they can get to
  the hole on their own legs: the line beside it before a back off the ball, so a guard has the
  nose over him on a sneak. A defender reads the mesh only from a back whose way brings him to
  the quarterback; a lead back going by him to the hole is a blocker coming, taken on, not
  tackled. A back leading or kicking out at the hole with nobody to his rule goes on through it
  for the first man there, as a puller does. A staff empties its bench only once the side behind
  can't make up the score on the drives it has left and the side ahead is as sure of winning as
  when it plays the clock out, with the side behind hurrying every drive it has left and kicking
  onside: two scores down with two minutes left, both sides play their starters.
  Checked by: `the line beside the hole takes the man over it before a back off the ball can
  claim him`, `a defender reads the mesh from the back the ride goes to, not a lead back going
  by`, `a lead back with nobody to his rule goes on through the hole, not across to the
  backside`, `a staff keeps its starters in, quarterback too, until the side behind can no longer
  score enough on the drives it has left`.
  A staff counts the drives left at a usual drive's pace (the snaps a usual drive runs, each the
  snap and, when the clock runs on after it, the time to the next: the clock waits for the snap
  after a third of them) until that leaves the side behind fewer
  drives of its own than the scores it needs; from then the side behind hurries every drive it
  has, and the count takes the drives at that pace, every second off the clock a drive's share
  fewer. That is
  when the clock is in the game: fourth downs are weighed by the odds of winning each choice
  leaves, so ten down with two minutes left a staff goes for it rather than punt the ball and the
  clock away. A staff changes its unit between series, not in the middle of a drive: a side
  behind playing for it keeps its quarterback through the drive it is on.
  Checked by: `two scores down late, a staff counts the drives it gets by hurrying and goes for
  it on fourth down instead of punting`, `a staff keeps its starters in, quarterback too, until
  the side behind can no longer score enough on the drives it has left`.
  Against a crowd the offense goes on a silent count: the line goes on the center's cue, with
  no beats of the cadence to jump on, and the hard count is worth only as much of the voice as
  the defense can hear. With the pocket going the passer weighs moving first (sliding away from
  the rush, or out of the pocket to a launch point either side) against standing in, by the rush
  as it would be on him there and the time his feet take to get him there, before he runs or
  throws it away; out of the pocket his eyes stay down the field. A passer who steps up and runs
  for it through the lane in front of him is committed to it: he doesn't turn back to get out of
  the pocket. The play-by-play stamps a live
  snap with the clock at the snap, after the huddle and the play clock ran off it.
  Checked by: `against a crowd the line goes on a silent count: no beat of the cadence to jump
  on`, `with the pocket going, the passer weighs getting out of it to buy time before running or
  throwing it away`, `a live snap's play-by-play time is the clock at the snap, after the huddle
  ran off it`.
  A catch's kind (attacking the ball with a man on him, or looking it in) is what his body does
  round it, the arm into the man and the tuck after, not a change to his hands; a ball knocked
  off its line is in his eyes only since the knock; a wet ball gives his hands as much less time
  to hold it as the leather grips less. A pump fake holds a man reading the passer till the ball
  would have left the hand and his reaction after it stays there, off by his own timing. The
  passer slides in the pocket at a shuffle and moves out of it at a jog, the gaits he throws
  from; on play action he rides the fake at the run's own mesh step. A zone man reads a release
  by the way the receiver is running, up the field or across it; a vertical declares once past
  the depth the zone plays from, a wall re-routes a man still in front of it a body's width
  inside where he is going, and an underneath man sits in the lane a body and an arm in front of
  the receiver. Kick cover lanes split the ground the returner can get across while the cover
  gets to him, no wider than the field holds them; a contain man stays outside him by his
  tackle's reach, and each man breaks down short of him by the ground his legs take to stop.
  Checked by: `a pump fake holds a man till the ball would have left the hand and his reaction
  after, whatever his ball skills`, `the passer slides at a shuffle and moves out at a jog, the
  gaits his feet throw from`, `a catch: wet leather gives the hands less time to hold it by its
  grip, and does not move where they land; the catch kind is no roll on the hands`, `an
  underneath zone man sits in the lane a body and an arm in front of the man he plays`, `kick
  cover lanes split the ground the returner can reach, no wider apart than the field holds
  them`.
  A lineman riding an edge rusher's arc brakes into the passer's depth, no faster than his plant
  stops him by it, so the two never stop dead from a run. A blocker finishing his man to the
  ground carries on the run he had and pulls up on his own legs (a cut's dive flies on till it
  meets the legs), and a man on the ground slides on till the ground takes his speed out.
  Checked by: `a guard riding an edge rusher's arc brakes into the passer's depth: his plant
  stops him by it, never a dead stop from a run`, `a blocker who pancakes his man, and a man on
  the ground, carry on the speed they had till their legs or the ground stop them`.
  Coverage defenders keep their assignments until the quarterback shows run. His next-step
  read accounts for the rush as he leaves the pocket, and a blocked rusher still occupies
  space in the lane. Checked by: `a passer reads coverage closing only after he shows run`,
  `a local lane read stops once a body closes the first step`.
  A man going for a pass keeps his feet inside the end lines and the sidelines, reaching for a
  ball past them from just inside. A route cut short at the end line has him pulled up there,
  not running through it, and in the scramble drill a man carried at the end line pulls up
  straight in from it before he works across to his grass. A cover man who can only tackle the catch meets the man
  running on from where the man's hands get to it. A jersey grab pulls the two men at each other
  along the arm, as hard each way, and takes away no more than the gap opening between them.
  Checked by: `near the goal line the defense and the routes keep inside the end line`, `a
  jersey grab pulls the two men at each other along the arm between them, as hard each way, and
  takes away no more than the gap opening`, `a cover man who can only tackle the catch plays the
  man from where his hands get to it, not where it would come down to his own chest`.
  A man on his way goes round a teammate, and round a man locked in someone else's block, as he
  goes round a man on the ground, easing up to get clear; only a free man of theirs does he take
  on. A chaser's read of a man running for the sideline keeps the run on the field: on down the
  line, his feet inside it. After the kick the kicker sets as the last man on the returner's line
  to the goal, short of the ball by the ground the returner covers while the kicker sees him go
  and turns to run with him.
  Checked by: `a man on his way goes round a teammate and a man locked in a block in his way, and
  takes on only a free man of theirs`, `a chaser's read of a man running for the sideline keeps
  the run on the field: on down the line, his feet inside it`, `a kicker goes back as the last
  man on the returner's line to the goal, as far short of the ball as the returner runs while he
  turns to run with him, flat out`.
  Before kickoff the live engine plays practice snaps of every kind the game needs, the kickoff
  and the try kicks among them, in the order the game is likely to need them.
- In live football a screen's linemen set soft: they give ground toward the passer with the man
  on them instead of anchoring, drawing him up the field, and when they let him go they open the
  door, a step aside off his way to the passer, so he runs on by them before they go out to lead
  the screen. At his spot before the screen has the ball a lineman is set there: he takes a man
  coming at it, and with nobody to take he stays on it rather than drifting toward the back into
  the next man's spot (`a screen lineman set on his spot before the catch stays set on it with
  nobody to take`). Anyone in a block who sees the ball on the ground lets go of his man and goes for
  it. A back's handoff can be knocked out as an exchange only while his take is still bringing the
  ball into his carry arm. A staff's passer snaps the ball on his first sound or a beat or more of
  cadence after the set (a beat about 0.7 seconds), mixed so the defense can't time it, the
  hard count more often on third or fourth and short and against a defense that has jumped today. Once a pass is
  caught, the passer trails the play from well behind the ball instead of running down the field
  to block. A punt return's vise man takes the punt team's widest man on his side as it lines up; a front
  man held up on the line (a safe front, set against a fake) takes the man across from him, one
  each, and stays on him till he sees the ball punted.
- In live football a defender reading his keys reads an end or a back going up the field by
  him, not coming at him and not blocking, as a release into a route (a pass) from his first
  step; a lineman with his hands on a man reads as a pass when he sits and catches him (a pass
  set) and as a run when he fires into him (a run block, or a pass set selling play action); a
  lineman in a pass set with nobody on him yet reads as a pass the same way, standing up as he
  kicks or slides; any other lineman's steps along the line read as a run's only from a man who
  hasn't set back off the ball. What he reads of a carrier's speed is the carrier's own legs: a hit that jolts the
  carrier is over as soon as it lands and doesn't show as a burst of speed. A blocker whose man
  the ball is well past (three yards up the field) lets him go to look for other work and doesn't
  block him again. A man in coverage goes round a receiver's body when his spot is across it,
  rather than run through him.
- A tackler's body never goes through the carrier's. One in his tackle whose body runs into the
  man before its arms land hits him there: the tackle lands as they meet, the hit taking the
  speed between them off both as any collision does, so a head-on hit at full speed can knock the
  carrier off his feet or stop him dead in the tackler's arms (a dive under a man in the air goes
  under him). The read of the tackle has the hit where the tackler's way into the man first comes
  to his body, and one already touching him and coming into him hits him where he is, as he is
  (`a tackler who runs into the carrier before his arms land hits him there: the hit takes speed
  off both, and the read says so`). A man already on him is pictured where he is to the man as
  the man is now, not to the spot the arms will land on.
- A run read reads a broken tackle as the play plays it. When a man gets to the carrier and the
  tackle doesn't hold (broken or missed), the rest of the run is read on from where the hit left
  him: at the speed and the way the hit sent him, with his balance coming back as it does on the
  field, along the way the read weighs (the open field's way, or the run after a catch). Every
  man not met yet comes to him as he now comes, and the beaten man is out of it. A hit that
  slows him lets the next man get to him sooner, in the read as in the play (`a run read past a
  broken hit goes on from where the hit leaves him, at the speed it leaves him: the next man gets
  to him sooner`).
- A tackler whose feet the hit knocks out from under him still has his arms closing on the
  carrier: going down with them round him, he pulls the carrier down unless the carrier drives
  out of them. Where a tackle lands off his aim is his own tackling; how hard the carrier is to
  read is already in where the tackler sees him, and the carrier's moves shift him on their own.
  A carrier already wrapped up in a pile covers the ball with both arms, so a punch from the
  next man in finds it covered; only a hit can jar it.
- On a handoff or a read, the passer's feet only shuffle with the back, so his arms carry the
  ball into the back's belly and ride it there as far as they reach. The back takes it where his
  arms close on it, inside their reach; a back who has run out of reach leaves the passer with
  it. A held ball never jumps between hands: hands take it where they meet it and bring it in.
- A defender on a pass in the air plays the ball before the hands of the man it is thrown to:
  a spot it reaches after the man's hands do (past him, over the top) is no pick, and with the
  man he plays through the hands at the point the man gets to it first. A receiver with a
  defender on him attacks the ball at its high point rather than waiting for it at his chest:
  running on with it, where his run takes him under it, never braking to wait for it where it
  first gets low enough, so the man on him runs with him to the catch. Checked by: `a cover man
  on a deep receiver is on him when his hands go out for it, not run on past him`.
  A ball over a lineman's helmet who never saw it thrown sails on by. The passer pictures a
  deep defender over the top of a route bailing with it and keeping his cushion.
- Offensive pass interference is judged on how much the contact took out of the defender's run
  (a glancing touch on a route is not a restriction), and a pick on whether the defender was
  plainly going with another man out in a pattern, as the official sees it.
- With his staff wanting the clock running in the last two minutes of a half (ahead late, or
  running out a half it can't score in), a carrier near the sideline stays in bounds and goes
  down inside the field to keep the clock running.
- On a punt the vise men get their hands on the gunners coming off the line, within five yards
  of it, and the gunners fight off the jam. With the ball coming down on him a returner makes his
  call from where he will field it: the run he reads against what the fair catch leaves him (on
  a kickoff the twenty-five, on a punt where he catches it), and whatever he reads, a fair catch
  when the first cover man will be on him before he has it secured, hard enough to knock it out
  of his hands. A kickoff's line sets five yards behind the ball (as far back as the rules let it start)
  and takes a running start timed off the kicker's run (his run from a standstill up to its
  pace): each man goes flat out once his legs would just get him to the line as the ball is
  kicked, to cross at speed just after it, no sooner than each man's timing lets him without the
  line being early more than about once in sixty kicks (each man takes his share of that
  chance); one with any of him across as it is kicked is offside, as plainly as he is across,
  and the kick plays on under the flag. A staff can kick off high to the goal line (a mortar) as
  well as deep, short or onside. Blocks below the waist are called on kicks too.
- A jammed gunner drives for the side of the vise with the most room, a stride past its
  shoulder and on down the field: the hands on him hold up only the run that goes into them, and
  a vise man staying in front of him has only his slide to do it with, so a quicker gunner gets
  round him. Out of their arms he is free the moment he gets there.
- A receiver takes a ball that comes inside his hands' reach where it gets to him, his arms going
  out to it; he never backs off a catchable ball to wait for a lower one.
- The staff's passer throws it away only once the play is gone: the pocket going, or through his
  reads with every man weighed. With reads still to come and the pocket holding, a covered read
  sends him to the next one.
- A defender squares up to a blocker coming at him only while the blocker is in his way to where
  he is going; one beside or behind him he runs away from, turned to his run.
- A defender on the receiver as a pass gets there plays through the receiver's hands: with the
  ball in his eyes and in his reach, a hand at the ball, from in front, beside or round him from
  behind; on the man without it, the receiver inside his arm's reach, a hand at the man's hands
  timed off them going up. Landing with the ball it knocks it away as any hand does, landing after
  it is a blow on hands that have it, and landing before it hits the arms with the ball still
  coming: that catch is gone, and it is pass interference when the official sees it.
- A loose ball still bouncing is chased to where a man can get his hands to it on its way down
  to his chest, and a man on his feet fields a hop at his chest; one on the ground goes to the man
  who falls on it.
- In live football a first down is the ball's own spot against the line to gain, as the chains
  measure it: a ball short by inches is short, whatever the whole yards round to, and the next
  down is snapped from that same ball, inches to go. The chains are set ten yards from the ball
  itself when a series starts; goal to go there are no chains, and the line to gain is the goal
  line itself, so a run short of it is never a first down. Checked by: `goal to go, the line to
  gain is the goal line: a run short of it is no first down`. A new possession starts from the
  whole yard. A carrier
  wrapped up goes down when the men on him pull harder than his braced feet hold his weight (arms
  low round his legs bind them); his legs either brace him or drive him on, not both, so a man
  bracing against being pulled over stops going forward, and a pile that stops going forward is
  blown dead as soon as the official sees it stop, not while the carrier is still tearing free of
  it. The tackle is the man whose arms were round
  him most as he went down, or the last man to hit him when nobody had him wrapped. Each side sees the other's men as a usual man of that position and
  build on a side as good as that school's starters (his speed where the ratings put a usual
  man's at that level, following the overall only halfway), known before kickoff from its film and its
  name, until they show more (how fast a man runs shows as he runs); a tackler goes after the man
  he sees with the ball, and a decoy he takes down goes down with him while the play goes on; a defender goes up for a
  ball only from where he can reach it, since nobody steers in the air, and a diving tackler
  flies where he left the ground. Several men can be tackling one carrier at once, and a man who
  takes him down while others hold him joins the pile. A defender knocking a ball away plays
  through the receiver's hands, there to tackle him if it sticks: one who can beat the receiver
  to a step in front of his hands plays it there, and one with him (over the top, trailing a
  step, beside him) plays it where the receiver's hands close on it; one who can't get to it at
  all runs on with the receiver to make the tackle, not to a stop, or, in front of the catch,
  sets at the spot facing the man and hits him as it comes down (a man facing the catch in
  reach tackles without first reading who has the ball). A ball knocked off a hand moves the
  hand too and slides along it against its grip, so a graze slows it rather than sending it
  up. The passer reads every one of
  them the same way. A catch reaches only as far as that catch's hands do, for receivers and
  defenders alike. The defense runs down a
  receiver from the moment the ball reaches him, not once he has his feet down.
- In live football a ball nobody holds lies loose until a player going for it reaches it and
  falls on it; players see it come loose (and see the ball change sides) a reaction after it does,
  and when men of both sides get to it together the strongest hold comes up with it: each pulls
  with his arms and weight as close as he is to it, as squarely as his hands land on it (off by
  his ball skills, and off the ball altogether past the basket his hands make). A carrier brought down in his own end zone is a safety, and a defender who recovers a loose
  ball there scores a touchdown. A punt shanked backward that dies in the kicking team's own end
  zone is a safety too, and counts as a punt of no yards. When the side that took the ball away
  fumbles, the same rules run the other way by whose impetus put the ball in the end zone: the
  offense on it in the end zone it attacks scores; the defense on it in its own end zone has a
  touchback when it gained the ball there and lost it there, and gives up a safety when its own
  fumble carried it in; its fumble dead in or out of the offense's end zone is a touchback for the
  offense. The offense getting the ball back after the defense had it starts a new set of downs.
  A fumble out of bounds forward comes back to where it came out. A kickoff's clock starts when
  the ball is first touched in the field of play (a touchback takes none); a kickoff out of
  bounds untouched gives the receivers the ball thirty yards on from where it was kicked, or
  where it went out if that is better; out of bounds off their hands, it is theirs where it went
  out. A punt or a field goal gets to a rusher's hand as a pass going by a man at the line
  does, judged where it comes nearest him: inside his hands' reach and under his reach up, only
  as high as he is off the ground or his jump has his hands, touching a man who never saw it come
  off the foot only when it hits him, unless his hands were already up in its way. A man going
  after a kick times his hands off the snap, as rushers know a kick unit's operation from film
  (the ball off the foot that long after the snap, then on toward him as the kick the kicker will
  really strike, his swing and its luck given as the answer; the kicker's aim and power are
  measured from where the ball leaves his foot, so a punter's steps into it never change the kick
  read before the snap: `a punt its rushers and cover read before the snap lands where the punt
  flies, aimed short of the end zone or not`),
  never off the ball, which is by him before he could react to it: near its line he has his
  hands up as it comes, and against a place kick a man on his feet and free goes up for it. A place
  kick's swing meets the ball as far off its height as off its line, so some come off low and
  some high; a kick is high off the foot by the line, so few are blocked. A kick comes off the hand as a
  knocked pass does, and a kick still going past the line flies on as the kick it was (the touch
  behind the line counts for nothing). A blocked field goal or punt behind the line is the
  kicking team's to advance as much as the receivers': one of the kicking team who picks it up
  runs with it, a down like any other from where he is brought down (a touchdown if he gets
  there). One that dies behind the line with the receivers never taking it is a down like any
  other from where it died; one that gets past the
  line is the receivers' ball (a field goal as on a miss, a punt where it died) unless they
  touched it out there and the kicking team fell on it. An onside kick is a touch kick off the
  kicker's own leg: a pop-up carries to its aim past the ten yards, a bouncer is driven into the
  turf, skids on low off its first bounce and kicks up high off its second (never a pop-up off
  the tee's first bounce, which the rules ban), struck at the pace whose hop comes down at his
  aim, as much as his leg has. A loose kick goes to
  the men who get to it, a fight for it when both sides do; a cover man who gets to a punt the
  receivers never touched downs it there, and one at rest that nobody moves to is dead where it
  lies after a beat; the kicking team falling on one the receivers touched in their end zone
  scores a touchdown, and a scrimmage kick never kicked (the snap got away) is a snap like any
  other. A kick bouncing free that no receiver has touched is the returner's to field while the
  rest keep to their blocks, and a punt bouncing untouched the receivers stay away from; off a
  receiver's hands, or on an onside kick, it is anyone's. A man at a loose ball picks it up only when
  nobody of the other side can get in reach of a tackle at it before he is there and has it up
  and going; otherwise he goes down on it. On fourth down or a try,
  a fumble that a teammate of the fumbler recovers is dead, and comes back to where it came out if
  he has it beyond that. A pitch that goes forward is a forward pass: incomplete if it hits the
  ground, and a foul from a man past the line or as the down's second. After a fair catch signal
  the receivers may not run with it: muffed or bounced and picked up by them, it is dead where
  they have it, and a kick that touched the ground first is no fair catch (no twenty-five-yard
  line on a kickoff). In the live game the clock after a snap
  keeps running on a tackle in bounds, starts again on the referee's ready signal after a run out
  of bounds (on the snap inside the last two minutes of a half), after a first down inside the
  last two minutes and after a foul taken (a foul after the whistle stops it only for the
  walk-off when the play let it run), and waits for the snap after an incompletion, a score
  or a change of possession; a foul before the snap leaves it as it stood. The clock reaching
  two minutes in the second and fourth quarters is the two-minute timeout, live or simulated: it
  stops there (or at the end of the snap that runs it under) and starts on the snap. A receiver
  who drives into a cover man before the ball gets there is offensive interference, as plainly
  as it moved the man; a cover man who moves into a returner in position to catch a kick is kick
  catch interference, and one who moves into the kicker after the kick roughs him when the hit
  rocks him off his balance and runs into him otherwise (none for a man driven into him by a
  blocker). A ball that came to the pocket of a receiver's hands and wasn't held is a drop; one
  only off his fingertips is just incomplete. A snap comes to the
  man's hands off them by how far it travels, more from a tired snapper or with a wet ball, and
  one out of his reach goes by him loose; a back hit before he has tucked a handoff away holds it
  only as loosely as he has it. Blocking in the back is legal only
  in the free blocking zone, three yards either way of the line and five either side of the
  snap, by a man lined up on the line in it on a man lined up in it, with the contact in it and
  only until the ball first leaves it. Blocking below the waist is legal only by a man lined up
  in the tackle box (five yards either side of the snap, from the neutral zone back to the
  offense's end line), blocking in it, from in front of the man, while the ball is still in it
  (a shotgun snap stays in it; the ball leaves it past the neutral zone or wide of it): a blocker
  cuts a man only where he judges it legal as his dive lands, from where his own ball is going,
  and one that isn't is fifteen yards. A carrier is down where the
  ball is as his knee touches, and out of bounds when a foot comes down on the sideline or past
  it (not in the air), the ball dead where it was as he went out. A pass caught in the air is
  judged where the catcher first comes down: in bounds a catch, out of bounds incomplete; a
  catch with a foot on the line is out. Every in or out call reads where the man's feet are. Who may
  catch a pass is settled by alignment as the ball is snapped: a man wearing a receiver's number
  (0 to 49 or 80 to 99) off the line, or on it at either end, whatever his position (a
  quarterback in the gun, a punter or a holder on a fake), but not a quarterback taking the snap
  hand to hand under center; one on the line with a man outside him on it is covered and
  ineligible, and like a lineman he may not be more than three yards down the field on a pass
  that goes past the line. The throw buttons go to the eligibles other than the passer, left
  to right. A receiver going for a pass in the air runs to where he meets it at a
  comfortable height on his feet if he can get there, high or laid out if not. A pass knocked off its line is
  anybody's: every man who sees it and can get to it goes for it, and it comes off the hand that
  knocked it by where it met the hand and the hand's own swing.
  Checked by: `football: a carrier run back out of his own end zone is a safety` and
  `football: a snap nobody catches lies on the ground until somebody falls on it`.

- In live basketball every player a person isn't controlling runs the staff's call: the set's
  steps once the ball is back at the point, then reads; the defense plays the coverage it called
  on every screen, helps and rotates, and a zone holds its shape: a zone man plays the man in his
  area off the ball from his area, toward him only as far as the zone sinks toward the ball (in
  the paint he bodies him as man to man would). The sets a staff runs and the
  kind of defense it plays (man, zone or press) come from the program's style; which of its sets
  it runs is read from the floor as the ball comes up, and which defense of that kind it plays is
  read again at every dead ball, the one that leaves the other team's next trip least.
  Checked by: `basketball: the call sheet follows the program style`,
  `basketball: the five run the called set, and the defense plays the coverage it called` and
  `basketball: a zone holds its shape while the ball is on the perimeter` in `tests/live-hoops-ai.test.cjs`.
- In live basketball a team's seventh foul of the half puts the other team in the one-and-one
  (the second shot only after a make) and its tenth gives two shots; a player's fifth foul puts
  him out. A foul on a shot gives two or three shots, one after a make, and a fouled miss is no
  field goal try. A shooter is protected until he lands: a foul on him in the air after his shot
  has already missed or been blocked is still a shooting foul, and that miss (or block) never
  goes in the book.
  Checked by: `basketball: the bonus gives the one-and-one at seven team fouls and two shots at ten, and five fouls put a man out`
  and `basketball: free throws come in ones and twos and threes, and the one-and-one stops on a miss`.
- In live basketball the offense has ten seconds to cross half court, can't take the ball back
  over it, has five seconds to inbound and 30 on the shot clock; a defensive foul in the front
  court leaves at least 20. A try that touches the ring resets the shot clock and stops it until
  someone has the ball, a defensive foul in the scramble included; the offense coming
  up with it again resets it to 20 in its front court (an offensive rebound, a missed last free
  throw, a ball out off the defense, a held ball on its arrow) and to 30 in its back court; off
  the glass alone, an air ball or a block, the clock runs on. A change of possession resets it to
  30, but to 20 when the new team throws in from its own front court. A throw-in of a team keeping
  the ball in its front court (a timeout, a common foul before the bonus, a held ball on the
  arrow, a double foul, a violation the other way) comes from the designated spot: inside the
  line from the corner to the elbow, the end line 3 ft outside the lane; outside it, the 28-foot
  mark on the nearer sideline. A ball the defense knocked out is thrown in where it went out.
  Checked by: `basketball: ten seconds to cross, never back over, five to inbound, thirty on the clock`
  and `basketball: a defensive foul in the front court leaves at least 20 on the shot clock`.
- In live basketball a man holding the ball in the front court guarded by the same defender
  within six feet for five seconds loses it (closely guarded); a new defender starts a new count,
  and with a man between them there is none. An offensive player may not stay in the lane for
  three seconds while his team has the ball in its front court; the count runs through passes and
  loose balls his team still controls (a fumble, a deflection) and stops on a try. A dead ball
  starts every count again; on a throw in in the front court it runs from the moment the
  inbounder has the ball at his spot, and the men in the play step out of the lane before theirs
  is up. The man with
  the ball who goes up with it or dribbles in at the rim has his count keep running but not called
  (the allowance), the person's man the same as the computer's; if he passes instead with it past
  three seconds, it is called. A man with a pass on its way that he has before his count runs out
  waits for it and goes up off the catch. A pass into a defender's feet or legs comes off
  them as a loose ball (only a kick on purpose is a violation, and nobody kicks on purpose). A try
  is the basket's while the ball is on the ring, anywhere in the cylinder above it, or on its way
  down with all of it above the ring and a line that gets to the ring; once it has touched the
  glass, any of it above the ring counts as on its way down. It is judged from where the ball is,
  missed or not. A hand of the team that shot on it while the basket has it is basket
  interference or goaltending: no basket (no point on a free throw), the defense inbounds from
  the end line. A defender's hand on it is goaltending: the basket counts. While the basket has
  it nobody takes it: a swing that has gone by it goes by it. A free throw is nobody's to touch before it reaches the ring, on its way up or down: by
  the defense it is goaltending, the point plus a technical (one free throw, after the rest with
  the lane empty, then the throw-in a made last free throw gives); by the shooting team, no
  point. A miss stays
  the basket's until it can't go in, and only then is the try over and the ball anyone's. A dunk
  going down through the ring is never goaltended. The ball touching the back of the backboard or
  the arm behind it is out of bounds, and a ball that comes up through the ring from below is a
  violation: either way the other team's ball at the end line. The face and edges of the glass are
  in play. The arm, boom and padded base holding the basket up are out of bounds, and the ball
  bounces off them. Nobody throws a pass the glass or the support behind it would stop, judged on
  the flight the pass really takes from where it leaves his hands. A baseline throw in from
  directly behind the backboard comes from the end line 3 ft outside the lane on that side. The
  basket the arena draws is the one the ball meets: one set of measurements (hoops.ts `BASKET`).
  A ball nobody has is out once it touches the floor with any of it on or over the line, or
  anything round the court: the scorer's table, a bench, the stands' front wall or the crowd. The
  table, benches and wall bounce it back, and the crowd stops it where it lands (hoops.ts
  `COURTSIDE`, the arena's own measurements). In the air over the line it is still live and can
  be saved. A ball touched by a man whose feet
  last came down on or past the line (in the air off a jump from there too) is out on him, where
  he is. A ball out of bounds is thrown in from the line it went out over. The defense knocking the ball back over half court gives the offense a new ten-second
  count.
  Checked by: `basketball: five seconds holding it closely guarded, a pass into a defender's legs comes off them live, a teammate over the rim takes the basket away`.
  Checked by: `ball physics, Nov 29: out of bounds the ball meets the scorer's table, the stands' wall and the crowd, never flies on out of the arena`, `ball physics, Nov 29: a loose ball that hits the scorer's table is out that moment, before it ever comes down`, `ball physics, Nov 29: the arena draws the basket the ball meets, and what holds it up is something the ball bounces off`.
- In live basketball a line pass is thrown as hard as its length asks: a short one with touch
  (6 m/s plus 0.6 m/s a meter), up to the passer's full arm on a long one. The pass read and the
  throw use the same speed. Bounce passes still go at his arm.
  Checked by: `ball physics, Nov 29: a pass is thrown as hard as its length asks, a short one with touch, a long one with his arm`.
- In live basketball the man a pass is thrown to plans his run to it once, the tick he sets off,
  and on the floor his legs run that plan: the passer's read and the defense's read of him read
  the same plan, so where they have him is where he goes.
  Checked by: `game 101: the man a pass is thrown to goes to get it on one run set when he starts, takes it as the ball gets to him, and every read of him has him on it`.
- In live basketball every man the AI moves plans his run each time he takes in the floor (his
  look, as often as his reaction lets him): to the spot he wants, or onto a spot on the move, round
  the bodies he sees then, with the same run plan every read of a run uses. Until his next look
  his legs run that plan and are never aimed again: a new spot waits for his look. He plans again
  early only when bodies knock him off it or a move of his own carries him. A read of where a man
  is going reads his plan. The person's own man, a man in the air and a run at a line he must stop
  inside of still go a tick at a time.
  Checked by: `planned runs, Nov 29: a man plans his run on his look and his legs run that plan until his next, never aimed again between; a new spot waits for his look, bodies knocking him off it plan him again`,
  `planned runs, Nov 29: in play every man on the floor plans his run again only on his own look, or once he is off it`.
- In live basketball bodies are walls to each other, as in any video game, for every kind of
  contact (a drive, a screen, a post-up, a box out, men off the ball). A man who runs into a man
  stops at him: his going into him stops there and his going along him is kept, so he stands at
  him or slides round him. Nobody's going passes to the other, nobody is knocked off his feet and
  nobody is moved off his spot by a man running into him. So running into a man is never a foul;
  hands (a reach, a grab) and contact on a shooter still are. Every read of a run meeting a body
  and of a drive into a man takes the same wall.
  Checked by: `bodies are walls, Nov 29: a man running into a man stops at him like at a wall and slides along him; nobody is knocked off his feet, carried or moved off his spot, whatever the contact`.
- In live basketball a staff calls its own timeouts for what they do to its chance of winning,
  and for its five: at a dead ball, to stop a run of eight points or more the other team has
  scored since it last did (once a run), and when the average energy of its five on the floor
  falls under two thirds (once, until they are back over it), the team getting the ball looking
  first; those two spend only the timeouts past the two it keeps for the end of the game, and
  never while a media timeout is due. After a made basket, with the ball coming to it
  and the clock running on the inbound, a timeout stops the clock for the seconds the inbound
  would run off. With the ball live in its hands, at any point of the game, a timeout gives it the best inbound play
  from the designated spot with the clock stopped, in place of playing on. Either way it calls
  time when that is worth more to its chance of winning than the same timeout kept for later:
  the same choice again on the trip it would otherwise have spent it on, at every margin the game
  can be at by then (spread as a college game's trips spread), as the game will be then (in the
  last minute the clock stops on a make anyway, so a timeout kept for that saves nothing). Its
  chance of winning is worked out straight from the score, the clock and the ball, nothing played
  forward: about one point a trip for the team with the ball, the final margin spread as a
  college game's trips spread over the trips the clock leaves, a tie going to overtime at even. A timeout rests
  both fives alike. A person's
  team is never called for. Late in the game a team behind on defense fouls the
  ball as soon as it can get to it when fouling gives it a better chance of catching up than
  playing the possession out, both worked out straight from the score, the clock and the other
  team's free throws, nothing played forward: fouling, each foul short of the bonus only gives
  the ball back out of bounds, in the bonus the other five shoots the one and one and in the
  double bonus two (at the line of the man fouled, then their surest shooter), and each time a
  quick possession comes back worth about a point; playing it out, the offense runs its shot clock
  down each trip and scores about a point, then its quick possession comes back. It fouls only
  when that chance is more than the forecast's own rounding above playing it out: down too far
  for the fouls to give it a chance it can tell from none (thirty down with three minutes left),
  it plays the game out. The bench makes the call on each tick it is asked and reuses it within
  that tick. The man guarding the ball fouls after his reaction and his rated run to the ball
  handler.
  Checked by: `the call to foul to catch up is made afresh on every tick it is asked, the same for
  every ask of that tick`,
  `rated: fouling to catch up is a closed form of the score, the clock and their free throws`,
  `rated: a staff calls time to stop an eight-point run and when its five is gassed, keeping two for the end`,
  `basketball: a staff calls time after a make when the seconds it saves are worth more than keeping it, never for a person`
  `basketball: behind late with the clock against them, the defense fouls`
  and `basketball: behind with several minutes to go, the defense does not intentionally foul`.
- In live basketball the staff ball handler weighs the actions available in the possession plan.
  Shot value includes the make and the foul. Drive value includes the matchup, help, the finish,
  and the kick-out. Pass value includes the receiving look and the risk in the lane. Clock,
  pressure, route readiness, and the current team action determine when to take a look. A catch,
  a planted screen, or pressure can bring the handler's next decision forward. The value of
  another possession also informs late fouls and staff timeouts. Checked by:
  `hold: keeping the ball is a flat point until 10 seconds are left, then down to nothing at the horn`,
  `shot worth: points times the make and the foul`, and `drive: the get-by is rated`.
- In live basketball each five takes its spots in the sets from its ratings whenever it changes:
  the best with the ball (handle and passing) at 1, the rim runner (finishing, the offensive
  glass, screening) at 5, the post hub (finishing, passing, screening) at 4, the better shooter
  of the other two at 2. Checked by: `roles: each five takes its spots from its ratings: the
  creator at 1, the rim runner at 5, the post hub at 4`.
- In live basketball each man thinks at his own reaction speed, slower as his legs tire: he takes
  in the floor, picks his spot or his read, and weighs his next choice on his own beat, never on a
  clock shared by the team. His read of a shot, a drive or a pass is off by as much as his court
  sense leaves it, more for a man farther off and in a crowd, less the longer he has looked; a
  defender's read of how quick a man reacts sharpens over the game. Who wins a race to a spot (a
  hand to a pass, a body in front of a drive, a loose ball) falls on the normal curve of how far
  off that read can be, so a man well short of a passing lane is no threat to it. A man reads one play past his own: a defender weighing where to stand
  reads the pass to his man and the catch, not the drive after it, and a look at the end of a
  cut or a run reads its miss as the board and the trip going on from it, read the same way at
  every depth. Every read comes on his own beat, as often as his reaction rating lets him take
  the floor in, however many others read on the same tick. Where he has several options (spots,
  lanes, post spots, dribble moves) he reads every one of them afresh on each beat and takes the
  best, keeping the one he has on a tie.
  A man reads the others where they are, every one of them: no read picks a few men to save
  time, and nobody holds a picture of anyone. His reaction rating is when he reacts: what a man
  shows (a shot going up, a drive, a pass) he sees once it has shown for his reaction, and he
  takes the floor in again once per reaction, going on with his last read in between, so a slow
  reactor still reacts late and a fake he bought keeps him going the wrong way until he sees it
  for what it is. A defender jumps a lane, goes up for a pass, bends
  down for one under his standing hands or reaches on the ball only on his beat, weighing the hand he can get onto it there (how far
  inside his reach the ball goes by) against what it leaves open. A drive is weighed against the
  help the defense's own rule would send, never the help that would stop it best: one man,
  the first of them to weigh it whose help takes something away, going once he has weighed it.
  A driver reads where his finish goes up from, and his next look comes when his legs have him
  there, so he goes up there rather than a stride past it. His finish is the textbook one, never
  one priced against the rest: a reverse in along the baseline, a dunk when his jump gets it
  over the iron (a person's man from as far as a step or two out: his gather takes him in to the
  rim; a computer's man only from where his own legs get it over the ring), a layup
  otherwise. A fingertip a shooter expects on his shot counts in his choice the way it
  pushes the shot in the air. A man on the
  dribble passes, shoots or steps into a move with it only once the bounce is within his reach;
  a ball out past his arm comes back to him, or he goes to it, first.
  A defender reaching on the dribble reads the handler as protecting it: a change of way only
  takes the ball farther from his hand, and a strip is read from where his hand really lands on
  it. No hand gets to the ball through the handler's body, in the reach weighed or the reach made.
  A driver weighs a hand in at his dribble from the side or behind on the way, from any man not
  already in front of him, the way that man's own reach is weighed; a handler choosing his
  dribble reads each defender where his legs can take him before he reaches. A pass is weighed
  against the moment the man it goes to can have his hands on it, out of the move he is in; one
  that gets there first comes off him. A pass off a teammate's body that the other team comes up
  with is the passer's turnover. A defender going up at a shot weighs his body coming down into the shooter anywhere on his
  flight until he lands, not only at the release, and can instead get set at
  his spot and go straight up, later but never into him. A defender never goes for a pass from a spot
  inside the back of the man it is going to. Of the points of a pass he can get to, he goes for the
  first he comes up with more often than not, on his feet or up in the air for it: a point he gets
  only his fingertips to standing never keeps him from the clean catch he jumps for, in play or in
  the passer's read of him. Checked by: `a man goes up for the clean catch of a pass rather than
  reach a fingertip to an earlier point of it`. A handler steps into a move that doesn't carry him
  (a hesitation, a crossover) only with his coast into its plant clear of everyone.
- In live basketball any hand in a shot's way on its way up touches it, whatever move put the
  hand there, as deep as it gets onto it; a person's jump at a shot still going up is a block or
  a contest, at a shot coming down a jump for the board. A staff picks its defense
  within its family from the other five's ratings: shooters rating above their finishers draw its
  plainest defense that presses most (over screens, the 3-2) over one pressing less, finishers
  above their shooters its plainest that presses least (under screens, the 2-3) over one pressing
  more; even, it keeps what it plays. It picks so the whole game, the last trip too, picturing
  nothing on the floor. Checked by: `staff: a staff picks its defense from the other five's
  ratings the whole game`.
- In live basketball a defender plays only what he sees: a pump fake looks like a jumper until
  it doesn't go, the pass he closes out on is the one the thrower's eyes and the ball show him,
  the shot he contests is the one he reads going up, a drive is a man he sees going. Each man
  plays a screen by its call once he sees the man coming off it, the first of the two making the
  call for both; the help, the rotation behind it, a double team and the man who picks up a
  roller off a trap are each one man's own call on his own beat, from where he sees the others.
  A person's defender who steps between the ball and the basket off his own man is the help (the
  one help: no computer man goes too), and his teammates rotate behind him as they would behind
  their own. Help and rotation start only in the half court: with the ball still coming up the
  floor (in transition or in the back court) the man nearest stops it and the rest get back to
  their own men. When the help goes back to his man, the man who rotated goes back to his.
  Checked by: `playtest: no help or rotation while the ball is still coming up the floor; a man
  who rotated goes back to his own when the help does`.
- In live basketball the team reserves a nearby outlet when the handler has picked up his dribble.
  The outlet approaches a legal passing pocket and stays available while the handler has the ball.
  The other players keep their assignments. Checked by: `pace: a man holding it with his dribble
  used gets a reserved outlet coming to meet the ball`.
- In live basketball the man on the ball who reads a drive as real slides with it: he plays the
  spot a reaction ahead of his man, going as fast as he sees his man go, never braking to stop on
  a spot the drive runs on from. A fake he bought he holds on where he stood until he sees it for
  what it is. Checked by: `pace: the man on the ball slides with a drive he reads as real, and
  holds only on a fake he bought`. Once
  the drive he reads stops coming, he goes to the spot it had and stops there instead of running
  on with a drive that is no longer going. Checked by: `a guard whose read of a drive stops coming
  goes to the spot it had and stops there; while it comes he goes with it`.
- In live basketball staying in front of a dribbler is a rated matchup, for a person's man and
  the computer's alike: each time the dribbler starts off or changes his way by a third of a
  turn or more, the man guarding him rolls his perimeter defense and speed against the
  dribbler's handle and speed (the same odds a dribble move gets by him at). Won, his slide goes
  as fast as the dribbler runs until the next hard change; lost, he is a step beaten, his slide
  slower than the run until he turns and runs. Either way he sees each change a reaction late.
  Checked by: `rated: staying in front is a matchup rolled on each hard change of the dribbler's
  way; won, he slides at his speed`.
- In live basketball the hand a man dribbles with is given, not worked out: the hand away from
  the man on him within two metres (guarding him or doubling first, else the nearest), pounded
  low when that man is within his reach; a person's handler and a man in a dribble move keep
  their own. A ball poked loose, in the driver's read, goes to whoever's rated run gets to where
  it drops first (out of bounds off the reach, still the driver's team's); in play it flies and
  whoever gets to it has it. A rebound tipped with the fingertips goes on to the near teammate
  where his team has the most room on anyone of theirs (out of bounds never). A pass's
  catch-and-shoot look is the catcher's shot at the spot it meets him against the rated
  closeout, nobody pictured at the catch.
  Checked by: `the dribble hand is given: away from the man on him within two metres, pounded low
  within his reach, nothing worked out`, `rated: a poked ball goes to whoever gets to where it
  drops first by rated runs; out of bounds off the reach it stays his`, `rated: a tipped rebound
  goes where his team has the most room on theirs (rated runs, out of bounds never)`, `rated: a
  catch-and-shoot look is his shot at the spot against the rated closeout, nobody pictured`.
- In live basketball a set's steps go on when the men the step before sent somewhere have got
  there (a cutter to his spot, a screener set, a big on the block), never on a count. A read that
  doesn't come once they are there is given up after the man with the ball has looked once more.
  A cut, a post-up or a pass in the set ends when what it gives is worth less than playing on.
  Inbound plays go the same way: each man's move on the slap or once the move it waits on is
  done. Late in a game, from the side, the staff runs the play whose look beats getting it in to
  the point and running the set. A person's inbounder throws for him only with idle help on and the pad let be.
- In live basketball a man off the ball plays the textbook spot, nothing pictured: up on the man
  throwing it in late in a game or in a press (off him deep any other time), up the line in the passing lane one pass away, deep in the gap in the help side
  two passes away, never more than a step off a shooter (a man whose open three, from his own
  rating, is worth a point), help side too, the nearest such spot the defense's scheme leaves
  him. Every other defensive spot is the textbook one too, nothing pictured: how far out a hedge
  steps, how deep a drop sits, where an iced ball is met, how far round a man chases over a
  screen, how far a zone sinks toward the ball, where a press sits in a lane and how deep its
  safety plays; a press's second man always comes to trap. A man defense picks up the ball
  farther up the floor the more pressure its call plays, and the man on the ball plays an arm's
  length off him (his hand just gets to the man's body, never his body in the man's), inside the
  arc and off a shooter behind it, and well off a man who isn't a
  shooter behind it; a closeout runs at the catch to that same spot. Checked by: `sag: an
  off-ball defender takes the textbook spot, never more than a step off a shooter by his own
  rating`, `cushion: the man on the ball plays a shooter (his own open three worth a point) an
  arm off him` and `defense: help and screen coverage go to textbook spots, nothing pictured`. A press's front man turns the ball toward the
  scheme's trap spots. A man getting back goes as far up the floor as he still gets to first.
- In live basketball a broken or completed action flows into team spacing. The offense reserves
  separate spots and assigns cuts or a ball screen while the other players clear space. A
  teammate can cut after passing when he has a path to the basket.
- In live basketball the men running the break spread over the rim, the wings and the trail spot
  the way that gives the team the best looks, and against a press over the outlets that give the
  best passes out; the men bringing it up go the way up the floor no defender cuts off before
  them, and a man caught short of that looks each beat for the pass out.
- In live basketball a dribble is a real bounce: each push sends the ball down from his hand as
  hard as he can keep it on his pace, once every two steps, across the floor to where that hand
  will be when it comes back up, and the ball comes back up as the floor and its air give it
  back; a bigger man's bounce is longer. A ball his hands met elsewhere (a catch overhead, a
  rebound) comes in to them, down to his chest, before the first push. Between his hand and the top of the next bounce the
  ball goes its own way, where a defender's hand can get to it. At each push the handler picks
  the hand whose bounce stays farthest from the hands and the bodies of the men near him,
  teammates too (a person keeps his own hand until he crosses over), and nobody walks his legs
  into another man's dribble. A pass flies as fast as his
  power and the swing of the throw give it. A tip or a swipe is as strong as the arm behind it;
  a man pulled off a ball in a tug loses his balance by how much stronger the other pull was.
- In live basketball a man shoots a set jumper when his plant stops his run before he leaves the
  floor, otherwise he pulls up off a hop; the same goes for catching to shoot. A dunk goes down
  with one hand away from a defender who can get a hand there in time, otherwise with both; a
  layup at more speed than he can stop is rolled off the fingers. A post man passes out when the
  pass beats his shot and his move, doubled or not.
- In live basketball a called set is run: its steps' looks come on top of what the ball's own
  movement brings, each as uncertain as any touch's until it comes, and the five stay in it until
  a read in front of the man with the ball (a shot, a drive, a pass, a move on his man) is worth
  more than running it on, or it breaks (a pass or hand-off it waits on isn't there, a screen it
  waits on is called off) or is run through. The swing back to the 1 that starts it is part of
  the set, not a look of its own. Until the man with the ball has weighed the set against what he
  reads, he runs it as called. Once he has read every man he could hit, nothing he reads beating
  it, he plays on by moving the ball to the best of them. A set is run through once every man has
  done his last step, not when the last step is called. A ball screen is set beside the man on the
  ball, on the side the set sends the handler, and a screen on a man sagging well off the ball is
  set where he has to come up through it. A defender plays a ball screen once he sees the man
  coming off it within his reaction and the way round the screener. A zone's men get back to their
  areas, not to a man. The man bringing it up walks it no slower than gets him across with the
  time his team's quicker trips take to a shot still on the shot clock.
- In live basketball a pass is worth what the man catching it can do: his shot off the catch,
  taking his man off the dribble as he closes out, or swinging it on. The shot and the drive read
  the same closeout: his man coming out at him to the cushion he plays him at, where the catch
  finds him and as fast as he is still coming, the rest holding where they are, so a man who
  closes out hard to take the shot away is going the wrong way for the drive. At the end of a
  drive that gets to the rim nobody sees the finish go up until it does, and the man it beat is
  behind him, not under the rim. A pass the play calls for
  (up to the point guard, the set's next pass, out of a trap) is thrown when throwing now beats
  holding it a beat longer, and an inbounder throws it to the best man he sees once he has
  looked every man over, or off his last look when his count leaves no beat to wait. A man who has used his dribble plays on only by passing. Nobody
  throws to a man standing out of bounds, who steps back in after a throw-in, or to a man in the
  lane whose three seconds run out before the catch. A defender's hands at a pass the same moment
  as the man it is thrown to: each man's hands land off where he puts them by his own error, and
  the hands deeper into it have it. Otherwise the man it is thrown to catches any pass that gets
  to him, turned to it or not (he turns as he takes it, whatever he was doing): he drops one
  only on a single roll of his ball security, about one in a hundred for an average man, and
  the passer reads it the same. The man who just threw it or lost it can take it again once
  it is no longer going away from his hand. A shooter still in the air when his make goes
  through can be fouled on the way down: the basket counts and he gets one free throw; a touch
  that wasn't a foul is waved off and play goes on to the inbound. A hand-off goes hand to hand only to the man
  taking it from him with his hands there; otherwise the man with it keeps it. A man stepping out
  of the lane on his count goes past the body in his way on the side nobody else stands on.
- In live basketball a man stops for a body coming at him but never backs off from it: stopping
  short is the other man's to do, and contact is the referee's to judge.
- In live basketball the referee judges contact by what it did to the man: a bump he takes on
  his feet is play on, however fast it came, and one that knocks him off his line is a foul by how
  far. A hand on the arm a man has the ball in is a foul as a hand on a shooting arm is; a hand
  that finds his body instead is judged by the defender's weight coming into him with it. A hand
  coming down on a shooter is judged by how fast it comes, and one bump that goes on is judged
  once, then again only when it gets harder.
- In live basketball a drive goes until the driver shoots, kicks it out or pulls it out: each
  time he takes in the floor he weighs the finish, the kick and pulling out against going on,
  and once he is at the rim with nothing there worth more than keeping it, he pulls it out. A
  person with the ball drives his own way.
- In live basketball a shooter's trigger is his shooting: a better shooter gets from his catch
  to his jump quicker, so a closeout reaches him later. Once he is off the floor his jump takes
  as long as it hangs, whoever he is.
- In live basketball every rating is read on one fixed scale, never against the league the game
  is played in: a better league plays a better game. A loose ball (a tipped pass, a fumble) goes
  to whichever man gets to it first. Any man who catches a pass can lose it, the man it was
  thrown to or a teammate it got to instead, and a ball that meets two bodies on one tick goes
  off the one it got deepest into. A shot blocked on its way up flies off the arc it was going up
  on. A person's go-to man is his first look on a set only when his shot is the better one
  there. Each man looks at the floor once a reaction, on his own beat, the ten beats spread so
  they don't land together; how busy a tick is never puts a man's look or his read of the floor
  off. Each man decides on the floor as he sees it: every other man a reaction late and off by
  his eye's error, and a ball in the air off by his eye's error on it, drawn once for the flight
  and closing in as it comes to him. His read of the floor on his beat (the look he gives his
  team next, his drive and the man on him) is made on that same floor as he sees it.
- In live basketball a turnover no one man had the ball for (the shot clock running out on a
  loose ball, a ball out before anyone had it) goes in the box score on the team's own line.
- In live basketball three officials work the game, each running to his place by the ball (the
  lead on the end line, the trail behind the ball, the center at the far free-throw line). The
  officials are perfect and let a physical game go: contact well past a clear foul's worth (1.6
  of it) is a foul, wherever they stand and look, and contact short of that never is; the
  nearest signals it. Running into a man is play on unless it puts him off his feet: a block, a
  charge or a bump away from the ball is called only on a man it knocks off balance, except on a
  man going up to shoot. Going for a miss or a loose ball the same: a box out, a crasher meeting
  it and the shoving under the rim are play on; only knocking a man off his feet (over the back,
  a push from behind) is a foul. Checked by: `referee: going for a miss or a loose ball, running
  into a man is play on unless it puts him off his feet`.
- In live basketball a dribble is lost only when a defender's hand gets to it. The bounce comes
  up at his hand wherever his feet take him (a turn, a reverse, a cut, a spin): where it comes up
  follows his hand every tick, and no body in its way, his own or anyone's, knocks it loose. A
  contest counts every hand that is up, from where it actually is. A pass to a man on the move is led to where he is going, and he catches it in stride.
- In live basketball the ball is the game's, not physics': a pass or a tap meant for a man goes
  into his hands once it comes within his arm and a step of him, wherever it comes; only a hand
  of theirs deeper into it first, or a rare drop, keeps it from him. A person's man always goes
  to get a pass thrown to him, and a person's stick leads a pass only as far as his man can run
  to it. A person's pass button throws it the way the computer's read would to that man (a
  line, a bounce under the hands, a lob over them), never a forced line into a man of theirs. On
  his team's throw-in a person plays the man coming to catch it, as in 2K (the point guard, or
  the nearest man to the ball), never the inbounder: a pass button calls for it and the
  inbounder throws it in to him then (pass the throw his read picks, bounce or lob), and
  otherwise it goes in on the inbounder's own read. The opening tip goes straight to the point guard of the man who wins it, and nobody
  else can touch it on the way. A person's defender stops at a guarding cushion off the men of
  theirs he plays up on rather than running into them. A person running along a line or at it on
  a slant stays in, his feet stopped at it however fast he came; only a run straight out at it
  takes him over. Holding sprint and shooting near the rim, any man whose jump gets the ball over
  the iron dunks it. Checked by: the `playtest:` tests in `tests/live-hoops-fixes.test.cjs`.
- In live basketball a defender off the ball plays the ball from the feet of the man who has it,
  never from the bounce of his dribble; at his spot with it staying put he settles in his stance,
  and he keeps the gait he is in (a slide, a backpedal, his stance) through small changes in his
  speed and way, and any man stays a step in a gait he has just gone into before another, so
  nobody flickers between them. Checked by: `playtest: against a man
  dribbling in place the defense settles, and nobody flickers between gaits`.
- In live basketball a drive that gets past the man on the ball (as the defense sees it, a
  reaction late) gets one help: of the men who get to the paint a step in front of the rim on
  its line before the driver does, the one off the weak side (his own man farthest from the
  ball), so the kick out is the longest pass. The driver reads the help by the same rule, the
  same man. He goes back to his own once he sees the man on the ball back in front of it.
  The man behind him rotates down once he sees the help leave. Checked by: `defense: a drive past
  its man gets one help, the man off the weak side who gets to the paint in front of it in time,
  the man the driver reads helping`. With the driver in his throw, the help stands as it is until
  the ball leaves his hands: nobody helps, goes back or rotates in a throw's windup; as it leaves,
  the men cross over (the man who rotated keeps the man he took, the help takes his). The passer
  reads them the same way. Checked by: `the help stands through a throw’s windup and crosses over
  as it leaves the hand, and the pass read has the help, the man rotated and the cross-over as the
  play does`. Only one man rotates to the man the help left: once one has, the rest stay with
  their own, so nobody is left free behind them. Each man plays a shot once he sees it go up.
- In live basketball a read of a man going with a moving spot (off his man, on the passer,
  getting back, stopping the ball) has him go with it as the play does: the spot's own going and
  his run onto it, braking onto it, settled at it where the play settles him, his legs tiring
  near his top on the floor, not on the spot; no read runs a man straight at a spot. Checked by:
  `a read of a man going with a moving spot has him where the play's chase does: the spot's going
  and his run onto it braking, never straight at it`.
- In live basketball a pass read checks whether an off-ball defender is settled on each of his
  beats through the windup. A defender follows a spot that drifts beyond his stance and settles
  again when that spot stops. Checked by:
  `game 114: a man off the ball settled at his spot is read starting off it once it drifts past
  where play has him settle, on the first look of his after it does`.
- In live basketball a pass read plays the ball where the defense plays it from: the passer's
  feet while it is in his hands, through the release, and the ball itself once it is out of them.
  Checked by: `a pass read has the men off the ball playing their men through the windup, as defend
  has them, never carried on`.
- In live basketball a pass read turns each defender's hips as his legs do: at his own turn rate,
  toward what the play turns him to (the ball, or his man where he denies him, off the ball; the
  passer on the ball, in help and stopping it; the catch once a close-out is within two metres;
  the way he runs getting back), opening up to run where his stance won't give him the speed.
  Checked by: `game 115: the pass read turns a man's hips as his legs do, toward what defend turns
  him to, at his own turn rate`.
- In live basketball the man with the ball decides after the rest of the floor, with his own
  men's choices of that tick already made: his read of each of them is of where they are going
  from then on, from where the tick found them (their legs' run of that tick goes in after, with
  everyone's), and anything read earlier in the tick from before their choices is read again.
  Checked by: `game 115: the man with the ball reads his own men's choices of the tick he decides
  on, so a man who picks his spot again as the throw starts is read going there` and `the ball goes
  where the read led him`.
- In live basketball a pass read turns a man's hips toward the way his legs are asked to go (the
  play's own aim at his spot), not the way he happens to be drifting. Checked by: `game 115: the
  pass read turns a man's hips as his legs do, toward what defend turns him to, at his own turn
  rate`.
- In live basketball a man steering round another who is going across his way, by more before
  they meet than they would miss by, goes behind him (the side he is coming from), the same side
  every tick, rather than bending off the side the miss happens to be on and stepping with him.
  Checked by: `game 115: a man running at another crossing his way goes behind him, the same side
  every tick, as each steers round the other`.
- In live basketball a man steering in front of a body he meets goes over behind him only once
  the man is going across his way by well past the miss (twice it), never flipping between the
  two sides on a hair either side of where the rules meet. Checked by: `game 120: a man steering in
  front of a body he meets goes over behind him only once the man is going well across his way,
  never flipping between the two rules on a hair`.
- In live basketball a man or the ball within a stride of the line down the middle of the floor is
  on neither side of it: the man on a man running the middle lane never flips to the help side
  and back on a hair of drift. Checked by: `game 120: a man running down the middle of the floor is
  on neither side of it: a hair of drift across the line never sends the man on him to the help
  side`.
- In live basketball a pass read turns the passer the way his throw turns him, toward the man as
  the throw starts, so a near about-face turns the same way in the read and the play. Checked by:
  `game 120: a pass read turns the passer the way the throw turns him in play, at the man as it
  starts, a near about-face too`.
- In live basketball a close-out read takes the defender's cushion again on each of his beats, off
  the man where the read has him then, as the play does. Checked by: `game 120: a close-out read
  takes his cushion again on each of his beats, off the man where the read has him then, as the
  play does`.
- In live basketball a man going with a moving spot (off his man, on the passer, getting back,
  boxing out a man on the move) runs the line to it his legs can hold: the spot's going and on
  to it along the line, never asking more than his top in all, so he cuts it off rather than
  chasing where it was. Checked by: `a read of a man going with a moving spot has him where the
  play's chase does: the spot's going and his run onto it braking, never straight at it`.
- In live basketball a read of a man going faster than he asks has him brake down to it at his
  plant, as his legs do. Checked by: `a read of a man going faster than he asks has him braking
  down to it at his plant, as his legs do, never easing down`.
- In live basketball the help stands through all of a throw's windup, the part the passer could
  still call it off in too; the pass read flies the throw all the way to the catcher's hands; a
  man going up or bending for a pass moves under it from the tick he calls it; and getting back
  behind the ball is one rule for the play and the read. Checked by: `game 100's pass-read
  mismatches: the help stands through all of a throw's windup, the read flies it to his hands, a
  man going up for it moves on the tick he calls it, and the read gets back on the play's own rule`.
- In live basketball every look counts the clocks: a shot that can't be out of his hands before
  the shot clock or the half runs out is worth nothing, so a man with the clock about to go puts
  up whatever he has without a rule telling him to. A set is run until any read of the man with
  the ball promises more than playing on, and a push lasts while what the man with the ball has
  now (his shot, his drive, his best pass) reads worth more than playing the trip on in the half
  court. A person's push is his own: it lasts while he brings the ball at his rim at a run or
  faster, and his teammates run their lanes off that, never off a read of his look. Whether a shot is a two or a
  three is where the shooter's feet last touched the floor before he let it go.
- In live basketball keeping the ball counts the chance of losing it: a team plays on to its next
  look as often as its ball has got from one man to the next. Nobody on the floor plays the
  foul count. Nobody hand-checks (a hand on the man with the ball is a foul in college). A reach
  is a rated roll: at a live dribble or a ball held, never at a man he sees going up with it or
  throwing it (a shot he contests, a pass he plays in the lane), he reaches when his hand knocks
  it loose more often than not (his reach at it against the man taking it away, his hand far
  enough into it that his swipe beats the man's hold: two hands on a held ball, one on a
  dribble, by his ball security, strength and footing, as play knocks it loose), and the ball
  won (a turnover's worth) beats a hand on the arm and not the ball, called as often as the
  referee's line calls it, at what the rules give for it now. In play a hand on the arm is as much
  contact as his forearm and hand put into that arm (never his whole body). A defender swipes
  once a touch: once he has reached at the ball his man has, he plays him with his feet until his
  man gets it again or he is on another man (a person's defender swipes when the person says).
  Checked by: `reach: a rated roll at a live dribble or a held ball, never at a man going up with
  it or throwing it` and `reach: one swipe a touch, and the read is of knocking it out of his
  hold, not only getting a hand to it`. A foul on purpose weighs the foul at what the rules give for it now: short
  of the bonus the ball out of bounds with at least 20 on the shot clock, in it the free throws.
  A defender beaten on the way to the rim takes the foul, a hand on the ball and an arm on the
  man, when that is worth less to the offense than letting him go (counting the chance his hand
  misses the ball and he comes in hard enough to be called for a flagrant). A help defender meets
  a drive at the first spot on its line he gets to before the driver, and plants there for the
  charge when his rated run there beats the driver's by a reaction of his, as the referee then
  calls it. Checked by: `rated: a help man is set for a charge when his rated run beats the driver
  there by a reaction`.
- In live basketball nobody of the team with the ball holds a spot in the lane: a cut or a roll
  ends there, a man whose spot is in it holds just outside it, a big running the floor goes to the
  spot beside the rim, and a man getting back still goes for a long rebound that comes down
  nearer him than any of his team.
- In live basketball a defender boxes his man out between that man and where the miss comes down
  by the book (weak side, long off a long shot), never off the rim alone, so a long miss is boxed
  out where it lands. A shooter weighs his miss by the rebounders and how near each stands to that
  spot, nothing flown off the rim.
- In live basketball the man with the ball weighs holding it too: his
  own look a beat on. Thrown out of a rotation, the ball leaves each rotator on the man he
  rotated to and the man he took him from on the one he left; off-ball defenders move their spot
  a step at a time, toward what leaves the ball less.
- In live basketball no pass is thrown harder than the passer's arm throws it: a pass his arm
  can't get to a man is not one the staff weighs, and a person's comes up short. A long pass goes
  as the outlet, thrown like a baseball from behind his ear; a lob is a short touch pass over a
  man in the way, never a long one.
- In live basketball a drive stopped short of the rim plays on from a new floor: the defense has
  collapsed on him and set, so the trip on from there is what the team's touches give it, never
  the man left open before he drove. Every read of a drive prices being stopped that way, the
  driver's own too: he plans no pull-up or kick-out before he puts it down, and picks them once
  he is stopped.
- In live basketball a three is a shooter's grooved shot: his release spread on it is a fifth
  tighter than his touch alone gives. Open off the catch a 65 shooter makes about three in ten
  and an 80 a bit over four; off the dribble with a hand on him, about two and three in ten.
  Checked by: `loop 16: a three goes up off a tighter release than his touch alone gives`.
- In live basketball a free throw is the shot a man takes the same way every time, set and
  unhurried: his release spread on it is a tenth tighter than his touch at the line alone gives,
  so an average college shooter makes about seven in ten as the ball flies, a poor one about
  half and a good one about nine in ten.
  Checked by: `free throws: an average college shooter makes about seven in ten, as the ball flies`;
  in play from the line they go in as often: `free throws in play go in as often as the bench throw
  from the line, and as read`.
- In live basketball a passer reads a few teammates afresh on each look, but the man he throws
  to he reads as he throws: never on a read of him beats old.
- In live basketball a bounce pass is thrown as hard as the passer's arm throws it, into the
  floor where it comes back up to the receiver's waist. One his arm can't bring up to the man
  that far away (a long one) is no way to throw it.
- In live basketball the man guarding the one a pass is thrown to reads the throw coming from its
  windup (a no-look shows nothing, and a throw-in has no man on the ball to read it off) and
  closes out on the catch a reaction after it starts. The passer's read gives him that head start.
  Every defender reads a throw going to the man it is thrown to, never the way the passer
  happens to face as he winds up or follows through.
  Checked by: `game 101: a man reads a throw going to the man it is thrown to, through the windup
  and the follow-through, never the way the passer happens to face`.
- In live basketball the man a pass is thrown to sets his run to it the first tick he goes for
  it and holds to it: standing, to the spot it meets him at, stopped there for it; on the move,
  through that spot at the pace he has (never faster than he can stop inside the lines). The
  passer's read of the throw, the man guarding him and a defender weighing a jump of the pass all
  read him on that run, set from him as that tick finds him. He stays on it through his catch
  until the catch's jump has him off the floor, then goes on at what he left it with. He takes
  the pass the tick it gets to him (within his arm and a step, no higher than his reach and a
  step, at its nearest or at his body), which on a lob is often ticks before it would reach the
  spot it was thrown to; every read of the throw ends that same tick.
  Checked by: `game 101: the man a pass is thrown to goes to get it on one run set when he
  starts, takes it as the ball gets to him, and every read of him has him on it`.
- In live basketball a man is off the floor from the tick his move's jump has him up, however
  little he has risen: his legs push on nothing from then, and his spring is the one his legs
  gave him before it. Every read of a jump has him leave the floor that same tick.
  Checked by: `game 101: the man a pass is thrown to goes to get it on one run set when he
  starts, takes it as the ball gets to him, and every read of him has him on it`.
- In live basketball a man of the passer's own team in a pass's way who sees it coming, faces it
  and is free gets his hands to it: held, it is his ball and the play goes on from him; fumbled,
  it is loose; hands that can't get to it leave it to come off his body. The passer reads a man
  of his it comes into, where he is going, as keeping it; none of his runs to it.
- In live basketball a passer reads any pass of his that comes loose (off a defender's hand or
  body, thrown off the man it goes to, or dropped by him) as the other team's ball: he throws it
  thinking of the turnover, never of who might come up with it. A ball the other team takes in
  play (picked off, or loose and come up with) costs his team their run-out the other way, a
  flat point and a half; handing it over dead (a make, a ball out, a board) costs their trip, a
  flat point. His own only a man of his who
  catches it in the lane. The play still races for every loose ball. A lob is a front-court
  throw: never weighed from or to a man behind half court. Checked by: `a pass read counts a ball
  that comes loose as theirs; his own only a man of his who catches it`, `a lob is never weighed
  from or to a man behind half court`.
- In live basketball the man on the ball reaches only when he would, and the man with the ball
  reads his hold against that same reach and the same odds of it getting there.
- In live basketball a man whose dribble is used weighs holding the ball by his best pass a beat
  on, the floor carried on meanwhile, and holds it only while the closely-guarded count leaves
  him that beat.
- In live basketball the man on the ball gets his hands up a reaction after he sees the dribble
  end, never the moment it does.
- In live basketball a man reads a pass out of the hand a reaction after it leaves, slower as his
  legs tire; a standing receiver steps to the ball from when it leaves the hand, a no-look once
  he sees it. A throw-in the count leaves no more looks for is thrown to a man read as it goes.
  The man nearest the ball takes it out, never the point guard: the throw in is to him.
  A line pass (chest, overhead, the outlet) goes out of the hand no higher than 25 degrees: one
  that needs more loft than that to get there is no way to throw it. A lob is a touch pass with
  a capped height above the higher of the release and catch. The lob input uses the outlet when
  the receiver is already too far away or the projected catch would be beyond lob range. An
  alley-oop is still available to a cutter at the rim.
- In live basketball a read pictures only the men nearest what it reads: a pass the man on the
  one it is thrown to (one man, the nearest guarding him, who closes out on the catch) and the one
  defender nearest the ball's way
  besides, two in all, and of the passer's own the man it is thrown to and the one nearest the
  way besides; a drive is a rated read (the man on the driver, a body in his lane, and the
  first of theirs to the paint as its help); a loose ball or a board each team's man nearest
  where it comes loose and every teammate of his no more than 2 m farther off; a shot the hands
  of every defender who can get one to it by the time it goes, however many (none on an open
  break, all four in a packed lane); and a man pictured
  running in a read minds on his way only the three men nearest him as the run starts. The man
  himself, on the floor, minds everyone. A pass read looks at the points of the flight three ticks
  apart, then at every tick either side of where a man gets his best hand to it. The man with the
  ball takes the beat for his look only when he is free to act on it: never while in a move he
  can't leave, in the air or down, or with a shot up, and not on the tick after one he let go by.
  Checked by: `a pass read pictures every one of theirs, however far off its way`,
  `speed: a pass read pictures the man on the one it is thrown to,
  however far he is off its way`, `speed: a loose ball is raced for by each team's nearest man and every teammate near enough to
  beat him there`, `speed: a
  man pictured running in a read minds only the three men nearest him`, `shot read: it pictures
  the hands of every man of theirs who can reach the shot, however many`, `speed: the man with the
  ball holds no beat while he is in a move he cannot leave`. The AI's shot, drive and pass reads
  rate each defender's contest rather than playing his legs and jump forward: a reaction on he
  carries on as he was going, then his legs take him to his contest spot as tired as he is and
  brake him onto it, the one law of his legs; from where that has him at the release he makes
  the call he makes in play (down with his hands up, up at it, or with his own man for the board,
  whichever leaves the shot worth least against the rest of the defense at its surest), his hand
  hiding the rim as a real one does. A man staying down on a shot has his hands up at it in play
  too, whatever his feet are doing. Checked by: `the shot read has each man where his own call on
  it has him: the call he makes in play, every other man at his surest`, `a man staying down on a
  shot has his hands up at it in play, as every read of him has them`, `a run to a spot read is
  the legs a tick at a time: his reaction carrying on as he goes, then braking onto it`. Checked by:
  `playtest: the AI's shot read rates each defender's contest (gap at the release, his speed, his
  hand) with no legs or flight played forward`. Who gets somewhere first is rated in closed form off a man's
  ratings, never his legs played forward: through his reaction he carries on as he was asked to
  go, then he runs at it from the speed he has its way, his first step fading as he nears his top
  speed, what he has going across it turned at his plant as he goes and what he has going away
  from it killed first, as fresh as he is and no quicker than his footing holds; arriving stopped
  he brakes at his plant. Checked by: `playtest: who gets where first is rated in closed form
  (reaction, wrong way killed, first step to top speed), nothing kept or played forward`. The
  rest of the AI's reads are rated the same way, nothing pictured or played forward: a pass fake
  is worth what it opens as often as the man on the receiver bites, and a dribble move gets a man
  by his defender as often as his handle and speed beat the man's defense and speed; a give and
  go, a pulled-out drive, a post man's spot on the block, an outlet against a press and a man
  getting open for a throw-in each go where they get to with the most room from the defense; a
  pass lane is read off the throw itself, its height and time worked out from the throw rather
  than flown; and a man reads another where he is, with no error on it, and reacts to what he
  shows a reaction later, his court sense showing up instead as the misread on what each choice is
  worth. Checked by:
  `playtest: the what-ifs are gone: a pass fake and a dribble move are rated, the off-ball spots
  read by room from the defense`, `playtest: a pass lane is read off the throw worked out, no
  flight flown`, `no picture of another man: every read sees the men where they are, and
  reacts a reaction after what they show`. A miss comes down by the book: off the weak side, as far out
  as four tenths of how far out it was shot from and never in under the rim, and each man going
  after it heads for the nearest point of that ring to him; the real bounce, box-outs and hands
  decide who gets it. Checked by: `playtest: a miss comes down by the book: long off a long shot,
  short off a short one, on the weak side`. A team fouling to catch up fouls with the man
  guarding the ball (with nobody on him, the first of them there), and a foul takes as long as
  his reaction, his run to his arm's reach of the man and the grab. Checked by: `playtest: the
  foul to catch up is the man guarding the ball: his reaction, his rated run to a grab of him,
  the grab`.
- In live basketball a man walking out to his free-throw place behind the arc keeps clear of the
  lane: from in it he walks up it past the line first, and from beside it under the line he steps
  out past the row of lane spaces first, so he never meets a man coming to a lane space head on. A
  man with a lane space who is in the lane walks up or down it to his own space before he steps out
  to it, never out between two men already on theirs. Checked by: `free throws: a man in the lane
  between two spaces walks up or down it to his own before he steps out to it`.
- In live basketball the man on the inbounder stands up on him arms up: up on him is just inside
  the line, his raised hands short of the boundary's plane, and his weighing of standing up on him
  reads the throw against those raised hands.
- In live basketball how deep a man's hands get into a pass is measured the same way everywhere:
  from where he gets a hand to it, on over the next ticks as it keeps coming at him, the deepest
  (the play's catch, steal or tip; the passer's read of each defender's reach, low catch, body and
  square-up; and a defender's own choice to go for it).
- In live basketball a read of a loose ball or a rebound takes the first man to it the way play
  does: his hands as deep as his move puts them into it, less where his hand lands by his error.
  Onto its middle he has it; a fingertip short of it knocks it on off his hand and it is raced for
  again; off it altogether it goes on to the other team's man.
- In live basketball a look a beat ahead (a man holding a dead ball) puts every
  man a beat on from where the looker sees him, going the way he sees him going, never where he
  really is.
- In live basketball a passer's read of a defender's race is off by as much as his read of the
  man's reaction can be, less as the game goes on.
- In live basketball every two-handed pass off the dribble first takes the time to bring the
  ball into both hands; a pass from up over the head takes the time to lift it there too, unless
  it already is. A man's normal pass is the one his hands are in: on the dribble to a man he
  faces, he pushes the ball on off the bounce with his dribbling hand, quicker, but with one
  arm's push behind it; holding the ball, or to a man he has to turn to, a chest pass. The AI
  and a person's pass button throw it alike. A pass let go from one hand (a push off the bounce,
  a pass behind the back) goes softer than a two-handed one.
  Checked by: `pass: his normal pass is the one his hands are in, off the bounce on the dribble
  to a man he faces, a chest pass holding it or to a man he turns to; every read of a throw a
  tick's one read`.
- In live basketball a man's legs work along the way he asks to go and across it: along it he
  speeds up, slows to what he asks at his plant and kills at his plant anything going against it;
  across it he kills what he has at his plant. Every read of where a man's legs have him is that
  same law, tick for tick. A man thrown to goes on at the run he last asked for through the
  passer's windup, onto his spot once he is near enough to stop on it, and the throw reads him as
  he is when it leaves the hands.
  Checked by: `the read of where his legs have him is the run they play a tick at a time: braking,
  speeding up and turning across, never a smooth curve ahead of or behind them` and `the
  ball goes where the read led him`.
- In live basketball the team that wins the opening tip taps it straight back to its point guard,
  who stands behind the circle for it. The tap goes off its aim only by a hand's small push error.
- In live basketball no shot is an air ball. A shooter's release is off long or short about
  twice as far as to the side, as real misses are, and however far off it is (contested, tired,
  hurried, a heave) the ball still catches the iron: a throw that would touch nothing is the one
  along his error that just catches it, as the ball flies it. An open three from the line by a man rated 75 at it goes in about a third of the
  time, a top shooter's about half. Where a shot's misses come off is read with those throws
  caught on the iron too.
- In live basketball a team's current plan, the clock, and what the players see on the floor inform
  the next decision. Whether the clock leaves time for another touch is his quickest pass to a
  teammate and the shot off the catch. The ball advances at a pace that fits the team's call,
  its transition runners, and the pressure on the handler. Checked by:
  `given the answer: no time for another touch is his quickest pass and the shot off the catch`.
- In live basketball a bounce pass always comes up into a man's hands on its way up, never
  topping out to drop onto them: one that can't get up to his hands that far away comes in
  lower, the highest it can on its way up. Its throw is solved, not tried: the hardest his arm
  throws it down at the floor, which is the quickest there. A lead pass is the answer in one
  step: thrown to where the catcher is after the time the ball takes to reach him where he
  stands, and his hands go meet it. A line pass to a man on the move is thrown to be in the air that
  long, softer for a man coming to it and never harder than the passer's arm, so the ball gets
  there when he does; to a man standing for it, who comes up the ball's own line, it goes as hard
  as the passer's arm throws it and meets him on his way; a lob flies the time its read gives it
  (its arc's time from the passer's hands at his size), so its lead is where the catcher is when
  it really gets there, and a bounce pass flies its own throw's time. A bounce pass too long to
  come up to him on its way up comes down into his hands, or rolls in to him, the softest that
  gets there, never slammed into the floor at his feet harder than any arm throws. The passer's
  read flies the same throw (the velocity his arm gives it, a line his arm can't get there in
  time coming in later, a bounce pass's same pick), and a defender's hand in it reaches from his shoulder at full stretch, bending down
  to a low one when he goes for it, as in play. Every defender is read where the play has him
  while the throw goes, on his rated legs. The man on the passer goes to his guarding spot (his
  cushion off the passer toward the rim, measured from where the passer lets it go, the one spot
  the on-ball defense steers to), held on the spot a move he bought has him on until his reaction
  to it is up; once the ball is out of the passer's hands nobody holds it, so he plays the passer
  off the ball, on his spot off him toward the rim and the ball, as the play does. The man on the
  catch closes out on it from when he reads the throw (in its windup when it shows where it is
  going in time, otherwise a reaction after it leaves the hand); before that he plays his man as
  the rest do. Every other man plays his man off the ball, on the spot off him he keeps, the ball
  in the passer's hands through the windup and in the air after it, as the play has him (never
  carried on the way he was going while his defense steers him somewhere else); a man the defense
  has on nobody goes on as he is. Each goes for the
  ball from where his play has him once he sees it in the air. Checked by: `the passer's read has
  the man on him where the play has him: on his guarding spot as it leaves the hand, then off the
  passer toward the throw as play plays him with nobody holding it`, `the passer's read holds the
  man on him on the spot a move he bought has him on until his reaction is up, then off the passer
  where he lets it go`, `the passer's read runs the man on the catch's close-out from when he reads
  the throw, and the play keeps it once the ball is in the air`.
- In live basketball a defender who read a throw coming in its windup keeps it read once the ball
  is in the air: his close-out on the catch goes on without a pause as it leaves the hand, and he
  knows who it is going to (the man the passer faced). Checked by: `the passer's read runs the man
  on the catch's close-out from when he reads the throw, and the play keeps it once the ball is in
  the air`.
- In live basketball a defender's rated jump at a shot is his jump in play: his run to the spot he
  goes up from lasts until his jump starts (his swing's middle timed to the release, as the play
  times it), not until the release, and from there his jump carries him on as the play's does,
  what he brings into it braked by his plant until he leaves the floor. His hand reaches for the
  ball from where that has him, and both the shooter's read of a block and his own call to go up
  rest on it. No foul chance is kept on a man's hands at a shot: nobody's shot is priced on a foul.
  Checked by: `a defender's rated jump at a shot is the play's: his run goes until his jump
  starts, then his jump carries him on, and his hand reaches from there`.
- A man thrown to keeps his course from the windup until
  he goes to get it, so the ball goes where the read led him, and the read has the throw leave
  the passer where his plant stops him, the throw in play thrown from there. Checked by: `the
  ball goes where the read led him: he keeps his course through the windup, and it leaves the
  passer where his plant has him`.
  Checked by: `a line pass gets to the man when its lead has him there: thrown to be in the air
  that long, the read flying the same throw`. Checked by: `a lead pass is solved where its flight
  time is his time to get there, and a bounce pass is his hardest throw solved for, no throws
  tried`.
- In live basketball where a man will be is where his legs take him on his ratings: his speed-up
  to as fast as he is asking to go and never past his top speed, his plant to slow down and turn,
  and stopped at the spot he is going to. A pass is led there, and every read of where a man will
  be (a screen, a box-out, a reach, the dribble, a driver's picture of the men in his way) uses
  the same legs, never a man slid on at the speed he has now. Checked by: `where a man will be is
  his rated legs: his speed-up, top speed and plant, as the play plays them`.
- In live basketball the first stretch played on a device plays a throwaway copy of itself for
  about five seconds as it begins, before its first tick, so the first time every read runs is
  never on a tick of the game. The made-shot table is unpacked as the game's code loads. Checked
  by: `the first stretch on a device plays a throwaway copy before its first tick, so no read
  runs first on a tick` and `the made-shot table is unpacked as the code loads, never on the
  first shot a man weighs`.
- In live basketball a defender bent down to a low pass never reaches for it with his standing
  hands over it; a pass into a man turned away from it comes off his body before his hands
  further on.
- In live basketball a passer reads each man of theirs making the same call on a pass he makes in
  play: on his own look beats from when he sees it in the air, from where his play has him then,
  the same spot to go for it from and the same "more often than not" call on it; a man who stays
  on his man is read against the ball all the way to the catch, his hands only on it facing it.
  Every whole game holds each pass's read, man by man, against what each man did, and fails on a
  call that differs beyond the read's error.
  Checked by: `a man going for a pass weighs his hands as deep as play takes them`, `loop 17: the
  passer judges a lane simply: how far each man is off it against his reach and legs, then his
  steal rating` and the whole game's `LANES` check (tests/live-hoops-game.test.cjs).
- In live basketball every read in a whole game is held against the play, not only the pass:
  each read any man makes at any depth (where a man or the ball will be, when, and how often a
  thing comes off: a drive getting by, help getting there, a call at a shot, a reach, a board, a
  loose ball, a throw's flight) and the play's own rolls (a shot's make, block and contest, a
  pass picked off or not clean). Spots fail on a mean miss past 0.3 m, times past 0.1 s, chances
  past 0.1 off the real rate, each only when it is three standard errors out over the trips.
  Checked by: the whole game's `every read in the game holds against the play, the whole game`
  (tests/live-hoops-game.test.cjs), on its own whatever else fails.
- In live basketball a shooter reads a man across the floor going for his shot only once that
  man sees it go up, a reaction after it shows; until then he carries on as he is. Checked by:
  `game 105: the shooter reads a man going for his shot only once that man sees it go up`.
- In live basketball a reach at a dribble reads the bounce coming up where the handler's hand
  goes, the spot it comes up at following his hand as he changes his way, as the play steers it.
  Checked by: `game 105: a reach reads the bounce coming up where the man's hand goes, as the play
  steers it`.
- In live basketball a miss still going up is read where the book has misses come down; once it
  has come off the iron, where its own flight has it. Checked by: `game 106: off the iron a miss
  is read where its own flight has it, not the book`.
- In live basketball a drive reads getting by his man as the play has it: the man's rated roll to
  stay in front, and beaten on it, his race back in front of him on his legs, the same race help
  runs to the spot in front of the rim. Every pass holds where the passer read the man he threw
  to when it gets there against where that man really was, caught or not. Checked by: `game 107:
  a drive reads his beaten man getting back in front as the race the play runs` and the whole
  game's read check.
- In live basketball a finisher already nearer the rim than the spot his run takes off from is
  read going up where he is, at once, as his look at the rim in play shoots where he stands; out
  on the floor he is read running in to his takeoff. The read is held against where he stood and
  the tick he started the move. Checked by: `game 108: a man already nearer the rim than his
  takeoff spot is read going up where he is`.
- In live basketball a defender who has read a throw, or seen the ball in the air, knows the man
  it was thrown to, as the passer's read of the throw has it; his eye's miss is only in where he
  sees it coming down, never who it is for. Checked by: `game 108: in the air a pass is read as
  for the man it was thrown to, however near another man stands`.
- In live basketball a read of a man's run (how long he takes to get somewhere, his way out of
  the lane) has the man guarding him off the ball going with him, where the spot the defense
  plays off him has gone, never carrying on across in a straight line. A way out of the lane with
  his own man sitting in it is read as the long way it is. A read of a throw is the exception: there
  the man on the man it goes to has his own read run for it, his close-out. Checked by: `a read of
  a man's run has the man guarding him off the ball going with his spot off him, the play's own
  spot, never on in a straight line`.
- In live basketball a man off the ball changes the spot he plays off his man only on his beat,
  when he takes the floor in again: a spot his scheme no longer allows as the ball and his man
  move he keeps until then, like every other choice. The passer's read of a throw has him take
  the spot again on each of his beats through the windup and the flight, with the play's own
  pick, on the floor as the read has it then. Checked by: `game 116: a man off the ball changes
  the spot he plays off his man only on his beat, a spot his scheme drops included`.
- In live basketball a man getting back in transition decides whether he is back in front of his
  man on his beat, and at once on a man new to him or when he starts getting back again; between
  his beats he keeps that call, so a close race with his man never has him flipping between
  sprinting back and playing his man tick to tick. The passer's read of him decides it on the
  same beats. Kept test: `a man getting back reads whether he is back in front of his man on his
  beat, never flipping tick to tick in between`.
- In live basketball the passer's read of a throw has the man it goes to run around his own
  defender where the play has that defender: off him until the defender starts on the throw,
  closing out on him from then until it leaves the hand. Kept test: `in a throw's read the man it
  goes to steers round the man on him where the throw has him`.
- In live basketball the passer's read of a defender chasing a moving spot takes the spot's speed
  the way the play does (off his man's pace, the ball where it is) and aims his run again from
  where it has him whenever the spot goes otherwise, never dragging him along with it, so a spot
  that jumps (his man crossing half court) never moves him faster than he runs. Kept test: `the
  pass read never drags a man along with a spot that jumps`.
- In live basketball every read of a man chasing a moving spot turns him the way the play's chase
  does: his steering asks for the spot's own going plus his run onto it, on the floor, and his
  legs kill what he has going across that on the floor and run him up to it along it, re-aimed
  tick by tick over his first steps. Never worked out against the spot, which would turn him the
  other way in his first step. Kept test: `the read of a man chasing a spot on the move turns him
  on the floor as the play's chase does`.
- In live basketball the passer's read of a throw has each man of theirs hold his ground, once it
  is out of the hands, on the man the cross-over gives him, and on nobody else: he never steps
  round his new man, and never keeps meeting the passer with the ball in the air. A leg's run
  steers round the bodies where they are by the time that leg starts. Kept test: `in a throw's
  read a man of theirs holds his ground on the man the cross-over gives him once it is out of the
  hands`.
- In live basketball a man getting back in front of his man in transition runs round his own man
  like any other body on his way, never braking behind him: he holds his ground on his man only
  when he plays him. The passer's read of him runs him round the same way. Kept test: `a man
  getting back runs round his own man ahead of him`.
- In live basketball a man's steering keeps to the side it took round a body for as long as they
  still meet, so a man coming at another near head on never flips sides tick to tick. Every read
  of his run starts from the side he holds and carries the side it takes from one stretch of his
  run to the next, as the play carries it from tick to tick. Kept tests: `the pass read has a man
  beaten down the floor in transition getting back in front of his man` and `a man's steering
  keeps to the side it took round a body`.
- In live basketball the passer's read of a throw in transition asks, at every check of the
  windup, who stops the ball, as the defense asks every tick: of the men on nobody else's man and
  back in front of the ball, the one soonest in front of it, unless the ball's own man is back
  there, each where the read's legs have him then. Kept test: `in transition the pass read asks
  at every check of the windup who stops the ball`.
- In live basketball a man closing out on a pass in the air runs to where he sees it coming
  down, off by his eye's miss on that throw: one draw for the throw, as large a share of how far
  the ball is from his eyes as his court sense allows, so it shrinks as the ball nears him. The
  passer's read of the throw has him close out to that same spot, from the same draw, his eyes
  where his run onto the catch has him then. Checked by: `the pass read has the man on the catch
  closing out to where his man is while the ball is in the hands, then off where it is going, as
  the play does`.
- In live basketball a man going up for a pass over his hands is read leaving the floor on his
  standing jump from the spot he is steered onto stopped, as he does. Checked by: `game 110: a man
  going up for a pass over his hands is read leaving the floor on his standing jump, however he is
  running now`.
- In live basketball the time a pass takes from its start to the man is its windup and the
  throw's own meet: from where it leaves the passer's hands to the man as his legs have him then,
  a man standing for it coming up its line. Checked by: `game 110: the time a pass takes from its
  start to the man is its windup and the throw’s own meet, from where it leaves the hands`.
- In live basketball a man going up for a pass near a line comes to it no faster than his hang in
  the air and his plant once down stop him inside it, whichever way he set off. Checked by: `game
  110: a man going up for a pass near a line comes to it no faster than his hang and his plant stop
  him inside it`.
- In live basketball every read of where a man running will be, or how long he takes to get
  somewhere, has him steering round the bodies in his way the way the play steers him: the same
  steering, worked out where the read has his run aimed, each body going on as it is going. Checked
  by: `game 111: every read of a man running has his steering round the bodies in his way, the same
  function the play steers him with`.
- In live basketball a man off the ball goes to his spot at the pace that gets him there when the
  ball could first come to him there, worked out to the pace itself, so his pace holds from one
  moment to the next and a pass read of his course holds with it. A person's man goes where the
  stick sends him, and reads of him have him steering round nobody. Checked by: `game 111: a man
  off the ball goes to his spot at the pace that gets him there on time, never a halving step off
  it from one tick to the next`.
- In live basketball a man stopping at a line brakes all of his speed at once, so a man going
  along the line as well needs more room to stop short of it, and every read of where he stops
  (his steering's cap at the line, whether a move lands him inside) reads it that way. Checked by:
  `game 111: a man stopping at a line brakes all of his speed at once, so going along it too he
  needs more room, and every read of his stop says so`.
- In live basketball a rebounder goes up for the ball only when his feet come down inside the
  lines with it: read on his legs to the spot he takes it from until his feet leave the floor, and
  on from there at what he leaves it with. Checked by: `game 111: a rebounder going up for it is
  read on his legs to the spot he takes it from until his feet leave the floor, and on from there
  at what he leaves it with`.
- In live basketball a ball a man holds is read where his move's hands will have it, as the play
  carries a ball in hands, and once a tick for every man reading it. Checked by: `game 106: a
  held ball is read where the play's hands put it, once a tick for every reader`.
- In live basketball a body run into another is pushed back off him by its share of the overlap,
  the lighter man more, in play as in every read of it.
- In live basketball a layup's error follows the finisher's touch, off the dribble a little
  more, and a hand in his face hurries it.
- In live basketball an inbounder with no play drawn up waits on his point guard to come open
  while the count leaves him another look, and throws to the best man he reads on his last one.
- In live basketball being tired takes only what a man's body does: his top speed, his first
  step, his cuts and stops, how high he jumps and his strength in contact. His shot, his free
  throws, his passes and his reactions are his own however tired he is. Only a man stumbling
  loses his own release.
  Checked by: `stamina: tired is only his body: his shot, his free throws and his passes are his
  own however tired`.
- In live basketball energy drains on the floor by how hard a man works and his stamina: an
  all-out minute costs 5% of his tank at 99 stamina, about 8.6% at 50 and 15% at none, so a
  starter's pace costs about 2% a game minute; a walk costs next to nothing, slowing down costs
  nothing, and getting going costs as much as the speed he gains it at. Nothing on the floor gives
  it back, standing and walking included: only the bench, timeouts and the half do. A man feels it
  from the first of it: his body is down evenly with his tank, to 70% when spent, so starters tire
  and the staff subs them.
  Checked by: `stamina: an all-out minute costs 5% (99 stamina) to 15% (none) of his tank, a walk
  next to nothing, and nothing on the floor gives it back`.
- In live basketball every read of where a man will be, how far he can reach, how fast he closes
  out and how high he jumps uses his legs as tired and steady as they are, the same as the play.
  Checked by: `stamina: where a tired man will be is his tired legs, as the play plays them`.
- In live basketball every read of where a man is going carries him on at what his hips let him
  have as they face now until they are round to where they are turning, then at the full stride he
  asks for, as his legs play it; and a pass is read to the man from where his legs have him as it
  leaves the passer's hands, as the throw is made then.
  Checked by: `a man turning his hips is read going at what they allow him now until they are
  round, then at full stride, as stride plays him; a throw reads its way to him from where he is at
  its release`.
- In live basketball a swing at a shot (a block, a contest) goes at the ball on its way up: once
  the ball has topped out his hand comes down and it goes by, a block or a miss, never a touch on
  its way down. A man whose swing would only get his hand up after it tops out stays down. A
  rebounder's jump takes the ball wherever it is, so he never goes up through a ball still on
  or over the basket (goaltending); that read covers every tick his hands are up, as play keeps
  them live.
- In live basketball a shot let go from behind the back of the glass (within its width) can only end
  dead, and every read of it says so: nobody takes it. One let go from under the ring or under the
  edge of the glass can still catch iron and drop in, and is read as the ball flies it. Every read
  of a shot's chance is the share of the shooter's release error whose flights go in, the whole
  shape of what goes in: off the glass a band slanting across long and wide, the throws that catch
  the side of the ring and roll round in, and a miss long that comes down off the glass and in; a
  release under the glass is read off spots under it, never blended across its edge. A finish goes up from
  its takeoff spot in front of the rim, a man already nearer stepping out to it; a man in behind
  the rim goes up out in front on the line that mirrors his.
- In live basketball a man going for a rebound or a loose ball never goes for it in a move that
  ends with him over a line, or still going at one faster than he stops short of it: with the
  ball his feet stay in. A save is the one that means to go out.
- In live basketball a man reaching for a pass goes for it only when he takes it more often than
  not; square to it, it comes into his body whatever he means.
- In live basketball the passer judges a pass's lane simply, as a player does: for each of the
  five men defending, how far he is off its line against how far
  his reach and his legs (his reaction to the throw, his run) take him before it gets there; a man
  who gets there has a hand or his body on it, and of those he picks it off on his steal rating;
  one it doesn't come to within his reach goes for it only when he takes it more often than not,
  but a ball that comes to a man's hands where he is going on to is his whatever he means, and
  the passer reads every one of the five that way, where he is going on to (with his man, on the
  passer, closing out). Checked by: `pace: the passer reads every man of theirs where he is going
  on to, not only the man on the catch`. It is only the passer's guess: what happens to the ball is the play's, its flight, every hand
  and body. A lob over a man's standing reach is clear of him.
- In live basketball hands take a pass, a miss or a loose ball on the tick it is deepest in them,
  as deep as it is then, never at the edge of their reach on how deep it is going to get.
- In live basketball a man standing in his triple threat holds the ball there, wherever the move
  before left it; a pump fake brings it up to his set point and back down.
- In live basketball the man with the ball reads one teammate's pass afresh on a look; the pass
  that would decide the look (thrown, or keeping him from his shot or his drive) is read again on
  it before it counts, never off an earlier look.
- In live basketball the man with the ball passes only when the pass is worth more than the trip
  going on, the pass is his set's, his dribble is used or he is due to give it up: never on a tie.
- In live basketball a catch in the front court never carries the catcher back over half court:
  he takes it at a speed he stops from short of the line, as at the sidelines.
- In live basketball a pass's read skips any point of its flight that no part of a man can reach
  by more than any read can be off; nothing it skips changes the read.
- In live basketball a man sees a loose ball change (a touch, a bounce) a reaction after it does,
  slower as his legs tire, in play as in every read of the race for it.
- In live basketball a defender's hands on a pass hold it or not by how hard the ball is going
  where they meet it; the passer's read weighs the same speed. A defender's hand knocks a pass
  off its way only once it gets onto the ball's middle: fingertips that only graze it leave it
  going on to the man it was thrown to, in play and in the passer's read. College passes get
  there.
- In live basketball a man with a ball screen set for him drives whichever side his read of the
  drive is worth more: toward the screen he comes off the screener's hip, away from it he
  rejects it, and the screener, seeing it rejected, rolls or pops. With two men in front of him
  (a trap, a hedge) his line goes between them or round the outside, whichever beats both.
- In live basketball a ball screen the man on the ball gets over or under, with him back between
  the man with the ball and the rim and nobody gone, is set again on his other side, once.
- In live basketball a no-look pass fools everyone who reads the passer's eyes, the man it is
  thrown to as much as the defense: he sees it out of the hand as late as they do, and his hands
  go to it only then.
- In live basketball a man coming off a screen away from the ball ends his cut where his read of
  the defense leaves him the best look: the set's spot, curled round the screener to the rim, or
  faded out behind the arc.
- In live basketball the play and every read share one rule for each touch: hands already out
  in a man's move (a slide's, hands up) take a ball inside them at once, seen or not; a man's
  hands go to a ball only once he is turned to it and free of his move; a man reacts as quickly
  as his awareness lets him, tired or not, the same in every decision and every read of him.
- In live basketball a throw-in is thrown squared to the man, never behind the back or without
  looking: a chest pass in, a bounce pass under the hands of the man up on him, or the outlet
  over the top when it is long, never a lob from out of bounds. Any man with the ball passes
  around the hands of the man on him: when they are in the way of a chest pass he throws the
  next textbook throw, a bounce under them, when it gets there surer (never into his legs).
  While the inbounder holds it, what the trip comes to is the trip going
  on from the throw in, as every read has it, not each of his passes priced.
- In live basketball a man with the ball whose three-second count leaves less time than getting
  out of the lane takes goes up with it.
- In live basketball a man with the ball doesn't start a fake, a pivot or a rip whose drift would
  carry him over a line before he stops, nor a pass whose drift carries him over one before
  the ball leaves his hands. A man a defender's contact carries over a line before
  he can stop is fouled by that defender, and no defender pushes a man where that would happen.
- In live basketball a dribbler weighs keeping it against the man on him at the ball now and
  at the next bounce he pushes: a hand that gets to that bounce strips it as often as one at
  the ball.
- In live basketball a man with the ball in his hands and his dribble still his keeps it by
  holding it (his triple threat) or by putting it on the floor, whichever the hands on him leave
  him likelier to keep, and never holds it into a closely-guarded count.
- In live basketball a passer reads his pass leaving his hands the way he will face as he lets
  it go, turned toward the man only as far as his windup turns him, from the spot it leaves
  his hands: a man standing there has it off his body.
- In live basketball every read a player makes runs the play's own code: a pass is read on the
  flight the throw really flies, a dribble on the bounce his push really sends, a defender's
  reach from where his hand can get to the ball round the man with it.
- In live basketball how soon a man gets somewhere is his own stride played forward: through
  his reaction he carries on with what his legs were asked, then runs at it all out, his hips
  coming round slower at speed, a slide or backpedal until they do, a plant capped by the
  footing taking off the way he was going, and nothing until his feet are back on the floor.
  The read caps his plant and his first step by the same footing the play does.
- In live basketball a read of a ball off a man is the play's own bounce: a pass off a man in
  its way comes off him the first tick of its flight it gets to him, off the side it meets; a
  pass off his hands, a catch that gets away, a ball knocked loose by a reach and a dribble lost
  on a cut each go as the play sends them. A read of a cut plays his stride through the push off
  the plant the way the play does.
- In live basketball a read of a miss is simple, never a rebound played out: each man pulls on
  the board by his rebounding (offensive less the defense's edge for the shooting team,
  defensive for the other, the same ratings the play rebounds on) and by
  how near he stands to where the misses come down, his pull halving every 1.5 m off it, and the
  defense's pull counts half again for its inside position, so a set floor reads about 28% of
  misses back to the offense. A defender gone at the shot pulls from where that leaves him.
  Checked by: `a miss is read off the rebounders and where they stand at the textbook spot: a set
  floor about 28%, the man under it gets it`.
- In live basketball a read of the man on the ball at a later tick runs him to his spot in front
  of the man with it as the play's legs do; one coming in too fast to stop there, or going away
  from it, is where those legs have him (past it, or still coming round), never set back behind
  where he is. Checked by: `a man steering to a spot is read on to it as his steering takes him
  there, never jumped to it: going away from it first, he plants and comes back`.
- In live basketball a read of a man's hands on a pass coming at him starts from the first point
  of its flight he has seen it by: his hands out in front of him meet it before his body does, so
  the point nearest his body is no start. Related test: `loop 19: the passer reads the man
  guarding the catch where he is going on with his man: the ball that comes to his hands there
  is touched`.
- In live basketball a read of a contest runs the defender to his spot as the play steers him
  there (on as he was through his reaction, then there and stopped), and puts his hand where the play's move has it as he goes up facing the shooter.
- In live basketball a read of whether a man gets to a point by a time (a rebound, a loose ball,
  a contest, being in the play) measures how far from it he still is then: on as he was through
  his reaction, wherever that takes him, then running at it all out. A point he stands on is not
  reached if his reaction carries him away from it first. A ball he reaches for is reached when his run
  brings it within the move's reach of him, from any side.
- In live basketball a read of a miss races for each place a shooter's misses come down that
  takes at least 5% of them; a place with less is part of the nearest place more come down.
- In live basketball the share of its misses a team gets back is read four times a second: the
  first shot look that asks races the way most of its misses come off as the play does (play
  itself flies every carom), and every shot
  look until the next read uses that share. A pass off a man is read four times a second for
  each man it comes off, where it comes off him and how it goes (to the metre): a pass read
  until then that has it come off him there that way uses that share.
- In live basketball a defender at a shot makes one rated call: down with his hands up where his
  rated run to his contest spot has him, or one jump at it timed to it when his run gets him
  there in time; a man not guarding the shooter may also stay home with his own. He takes the
  one that leaves the shot worth least against the other defenders' rated hands, the foul his
  run carries him into and, leaving his own man, the board he gives up counted. The shooter reads
  him by the same call; nothing is played forward, and his real jump plays it out. A man who
  can't be up by the release can still go up: his hand meets the ball on its way up, as the
  play's swing does, while it is still rising; his hands rising in the shooter's eyes as it goes.
  Checked by: `a defender who cannot be up by the release still rates going up: his hand meets
  the ball on its way up`.
  Checked by: `rated: jump or stay down at a shot is a pick of his rated ways, his own man or (for
  a helper) home, nothing played forward`.
- In live basketball a man going up to block a shot runs to where his arm, up in his jump, gets
  into the ball at the release (never into the shooter's body), and his hand goes to the ball as
  far as his arm reaches from his shoulder, the way hands go to meet a pass: past the ball's
  middle (less his rated hand error) a block, on it a fingertip, short of it nothing. A hand that
  misses the ball and comes through the shooter's arm is a foul to call. A contest is a hand
  straight up in the shooter's eyes from his contest spot. The shooter's read of him rates the
  same hand from the same spot. The same for every player.
  Checked by: `a swing at a shot: his hand goes to the ball as far as his arm reaches from his
  shoulder`, `a swing at a shot: the read rates the hand the play's way, a block's arm from his
  shoulder in the air` and `a contest is a hand straight up; a block runs to where his arm in the
  air gets into the ball`.
- In live basketball a drive read is worked out once a tick for the man, as the reader sees him:
  its way, each defender's rated run to it, the pokes and the finish. A read of the floor and the
  man deciding read the same drive, the one read.
- In live basketball the computer never throws a no-look or behind-the-back pass; a person may.
- In live basketball the shot a man goes up with is picked by where he is, never priced against
  the rest: at the rim his finish, behind the line a three, in layup range a layup, elsewhere in
  the lane a floater, anywhere else a jumper (set) or a pull-up (on the move). The hook and the
  fadeaway are post shots for the computer.
- In live basketball a person's shot is his own, from what he presses, never priced: in the post
  a hook, a fadeaway with the stick away from the rim; anywhere else the stick away from the rim
  a fadeaway; at the rim, or with the stick toward it where a finish's gather takes him in to it,
  a finish (a dunk with sprint if he gets up for it, a reverse along the baseline, otherwise a
  layup); otherwise the shot for where he is.
- In live basketball a computer defender makes one call at a shot: stay down with his hands up,
  or go up at it. Going up is one jump timed to the release; whether it blocks or contests is
  where his hand meets the ball, and how it looks is where he goes up (a swing at the rim, the
  chase-down from behind). He runs to his spot in front of the shooter and never flies by or
  stops first; the foul his run carries him into counts against going up. A man too far off to
  get up in time stays down with his hands up.
- In live basketball any turnover hands the other team the ball for a trip of its own (the shot
  clock, or what is left of the game clock if less), worth what any of their trips is. Nothing of
  how the ball was lost is pictured.
- In live basketball a pass goes as the textbook throws it, never a throw priced against the
  rest: the outlet when it is long with the ball in his hands; a lob to a man posting up whose
  defender fronts him; a bounce pass to a man posting up or cutting; a chest pass otherwise; over
  his head when the ball is up there already. The next of those only when the one before can't
  get there (his arm, the glass, half court), and last a lob up over what is in the way when it
  is near enough for a touch pass. If a defender close to the ball blocks a short line pass as the
  passer gathers under control, he tries a one-handed release on the open side. He uses the
  bounce or lob if it offers a safer lane.
  The plain pass button uses the same release hand, catch point and flight time that the read
  selected. A person may also choose a bounce pass or lob. A defender in the way of a
  pass takes what his hands can take where he gets them to it, even where the ball would hit his
  legs first: a man standing on a bounce pass's line bends or reaches to it, as in play.
- In live basketball an overhead pass is thrown only from a hold, never off a live dribble; a
  dribble pass only on a live dribble.
- In live basketball a bounce pass's aim is found by flying each try for twice the plan's time to
  the catcher plus the read's ticks past it; the pass thrown is then flown in full.
- In live basketball a pass read checks each defender at every tick of the ball's flight up to the
  catch, as play does, so a man running to cut it off anywhere along the line is read.
- In live basketball a line pass takes as long as the quickest throw his arm has that gets it
  there that high, on the gravity arc at any angle; a pass no throw of his gets there falls
  short and is not thrown.
- In live basketball a ball knocked loose is read as it goes: off whoever it came off the way
  it bounces off him, along its flight, the first man whose hands get to it on its way having
  it, and out of bounds off the last man to touch it when it reaches the floor over a line
  first; every man goes for it only a reaction after it comes loose, his move for it started no
  sooner, however near him it is.
- In live basketball a pass that comes into a man of the passer's who has seen it coming (the
  man it is thrown to watched it thrown), facing it and free to move, goes to his hands, held on
  the same terms as a defender's hands on a pass: far enough onto it for how hard it comes,
  square to it or only reaching, his hands landing off where he puts them by a catch's error (he
  sees it all the way). A piece of it comes off his hands loose, his lost ball, not a bad pass;
  the passer reads every catch the same way. Only a pass he couldn't see, from behind him or before
  he has reacted to it, comes off his body. A teammate lets a pass by him go on. The same holds
  for a defender who has read the pass, for a loose ball coming into a man who has reacted to it
  coming free, and for a miss off the iron: each goes to his hands (caught, tipped or off his
  fingertips as his hands land on it), and only one he couldn't see, or his hands miss
  altogether, comes off his body.
- In live basketball, with the shot clock all but out, the man with the ball shoots or passes
  now: no touch gets a shot up quicker than a pass, its catch and a jump shot take.
- In live basketball a shooter fouled on his way up with the ball still in his hands goes to the
  line: nothing after the whistle (his feet down on a line, the shot clock) is a violation.
- In live basketball a jump shot misses long or short about twice as far as it misses to the
  side: front iron and back iron more than left and right, both seen, and a shot that falls a
  metre short of the ring rare from a man's range.
- In live basketball a staff may also call time with the ball live in its hands, to keep it when
  the count about to run out (closely guarded, the shot clock, the inbound's five seconds) leaves
  the most it can do worth less than the ball thrown in again with the shot clock it has, by more
  than the timeout is worth kept for later. A person's request with none left is granted, at the
  cost of an administrative technical foul: two free throws for the other team, no team foul,
  then play goes on where it stopped. Once the ball is at the inbounder's disposal the other team
  can't call time.
- In live basketball the free-throw shooter has ten seconds and stays behind his line until the
  ball touches the ring; the men on the lane stay out until it leaves his hands and everyone else
  stays behind the line extended and the arc. His own team breaking a line loses the try (the
  ball over after the last one, or after a technical's or a flagrant's, the throw-in they were
  going to have anyway); the defense breaking one makes a miss a try again. The official
  hands him the ball once everyone is in his place.
- In live basketball a foul on the man with the ball by a defender out of legal guarding
  position is a block, a man with the ball running into one in it is a charge, and an airborne
  shooter coming down into a man who had his spot commits a player-control foul that takes the
  basket away. Moving into a man means closing on him, whichever way the defender faces: sliding
  sideways or back to stay in front is legal, wherever on his body the man meets him. A man
  with the ball who runs up the back of a man not coming back into him is the one responsible
  for the contact (contact from behind): that man has his spot. Away from
  the ball a defender still closing on a man of the team with the ball gave him no time or
  distance, so contact between them is the defender's foul; running alongside a man who comes
  over into him is not moving into him. A defender meeting a set screen on
  his way round it is incidental contact unless it puts the screener off his feet. A defender who
  goes straight up from a spot he had keeps it (verticality). A help defender (not the man's own)
  with any part of his feet in the restricted area under the rim (the 4-foot arc, then straight
  back to the backboard's face) can't draw a charge, unless he went straight up from a set spot to
  block the shot; a man going straight back up with his own team's miss has no help defenders. Contact
  far past a foul with no play on the ball is a Flagrant 1 (two shots and the ball); twice that is
  a Flagrant 2, which also puts him out of the game, and a third Flagrant 1 does too. Two men fouling
  each other at once is a double foul (no free throws; the team in control keeps the ball, else
  the arrow). A grab to stop the clock is a common foul, never a held ball even with a hand on the
  ball, always called, and flagrant only when the contact is far past a
  foul: arms that wrap a man take hold of
  him, so only his weight coming in or the pull counts, never the arm's swing. Officials judge the contact they
  see, never a man's ratings: a man who draws fouls goes into contact upright and gives with it,
  and a disciplined defender's hands land closer to the ball. A foul by the
  team in control of the ball, on a pass between teammates too, is a team-control foul. Each
  man's share of a collision is how hard he came into it.
- In live basketball every body moves on its legs: a move that carries a man its own way (a
  step-back, a spin, a euro step, a hop step, a fadeaway's drift) takes him there from the way
  he was going, changing it no faster than a planted foot can, and off the floor he flies on at
  what he left it with; the man a pass is thrown to runs, slides and backpedals to it like any
  run, round the bodies in his way. Every forecast of where a move takes
  him reads the same legs: a man running to a spot is read braking onto it from the moment his
  run has to, at every moment it is read. A pass is thrown to the spot and time the passer read
  it meeting his man as he chose it.
  A throw leaves the passer's hands only within a quarter turn of the way he faces: a pass to a
  man farther round waits on his turn, and the man it is thrown to, watching it thrown, has his
  hands up for it from the windup, taking one that gets to his hands early. A dribble runs into any body in its way and comes loose
  off it. A man who has used his dribble moves only on his pivot: a person's stick or a move
  button then pivots or jabs, never a second dribble. A defender holds his ground on the man with
  the ball he guards, steps in front of, or is the nearest to on his way to the rim, and on the
  man he guards off the ball, never stepping round him, the person's man the same as the
  computer's. While the passer winds up to throw, his teammates keep the runs they are on, the
  way he reads them, and answer the pass once it is out of his hands. A person's stick runs his man straight where it
  points: no braking round the bodies in his way and no line held for him, so he can run into a
  man, step out of bounds or take the ball back over half court, and the contact, the referee and
  the rules call it. The staff never throws the ball back over half court: a pass is out only
  when the man's feet are behind the line where it meets him. On a shot, of the men of the shooting team who get to
  where the miss comes down by the time it comes down there (or the one who gets there first of
  those who can still go, when none does: not a man already sent back, nor the shooter still up
  in his shot), as he sees them, the best offensive rebounders go to the glass, never more
  than three; the rest get back.
  Checked by: `on a shot the men who get to the miss in time go to the glass, one to three, the
  rest get back`.
- In live basketball a jump shot (a jumper, a three, a pull-up) is a plant: his legs brake what
  he carries into it, the stick never drives him, and he goes up once one more step would stop
  him, so a pull-up off a drive is a hop, never a long jump; every forecast of where it goes up
  waits on the same stop, held at his plant on the floor until his legs have stopped him, never
  still going as he leaves the floor, and so does the meter.
  Checked by: `a jump shot read goes up where the play has him: held at his plant until his legs
  stop him, not still running`. The meter's top is the top of his push on his
  own clock: his trigger's pace and his jump's hang. A person's jumper is his shot from its start
  for the referee: fouled as he rises, he shoots free throws. A person's steal goes where he reads
  the ball will be when his hand gets there, as the computer's does. A man's two gather steps are
  as long as the speed he gathered at made them. A ball knocked loose off no try (a poke, a pass
  off a man) is no rebound: the offense's men out of its race play the trip that follows, to
  their places when they read getting it and back when they don't. The trip is the offense's
  until one of the defense has the ball, so the defense's men out of the race go on defending it
  as they were, a zone holding its areas.
- In live basketball a person's man goes after a ball off the rim or loose with the move the
  computer's man would meet it with where it comes to him: one he takes on his feet (a scoop, a
  gather, a catch at his chest) he takes as he gets to it, one he has to leave the floor for when
  he presses jump. A defense lets a throw-in go in: each man takes his place off his man, nobody
  denies a lane and the man on the inbounder plays off him deep. Only in the last minute of the
  second half or overtime, or in a press, does it play the throw: each man takes the textbook
  spot off his man (deny one pass away), and the man on the inbounder stands up on him, arms up;
  no part of him, his reach included, may come through the boundary's plane. On a free
  throw whose miss is a live ball (the last, or the front end of a one-and-one)
  the lane goes in on the release, whatever the shot does. The man bringing it up weighs his own
  shot against playing on, so with the clock about out he heaves it. A trip at the end of a game
  that no basket of it can swing (a three moves the result by under one percent) is played for its
  points like any other trip: never a heave from where he stands with the shot clock full. Checked
  by: `late game: a trip no basket of it swings is played for its points, never a heave from where
  he stands`. A person's Double sends the
  nearest man who isn't already on the ball. A person's lob is an alley-oop only to a man the
  computer would throw one to, and on a throw-in his button picks the throw, as in live play.
  A person's pass button throws a long pass (over 9 m) as the outlet up over his head, as the
  computer throws it, never a chest pass the defense can step into.
  Checked by: `basketball: pass held after the throw is a give-and-go: the passer cuts and gets it back when it is let go`.
  A person's buttons mean offense while his team is in control of the ball, held or on a pass
  between teammates, so pass held through his own throw is still pass (the give and go).
  A person's man who catches on the move or lands with a board keeps the ball in his hands and
  stops on his gather steps unless the stick takes him somewhere, as the computer's man squares
  up. A man going after a loose ball or a board starts his move at where the ball will be, timed by
  where his run carries him into it; each go he has at it is its own, so a man who missed it once
  can still take it on his next.
- In live basketball the ball at a restart is where the rules have it: after a make it comes down
  where it came through the net and the man of the team who gets to it first picks it up and
  takes it out; otherwise the official has it at the restart's spot (where it went out, or the
  designated spot) and hands it to the first of the team there. After a make the team taking it out goes about it from the make: the first to the
  ball goes to it, the point guard comes back for the throw and the rest head up the floor. The
  inbounder goes around bodies like anyone else. With the clock running he gets to the ball and
  the line by the time his first receiver can be at his catch; with it stopped he walks. The
  five-second count starts as it is his. A person's man walks to his place for free throws with
  everyone else, and the stick is his again once the lane goes in. Between free throws the official tosses
  it back to the shooter. The shooter plays his own miss like his teammates once he is down:
  to the glass if he gets to the miss in time, back otherwise.
- In live basketball after a made basket the inbounder may run the end line, after a timeout
  too: with nobody worth throwing to, he steps along it away from the man on him, to the nearest
  spot two strides that way he gets to with time on the count to throw, never behind the
  backboard. No throw is priced from each spot.
- In live basketball a dribble move that carries a man (a retreat, a crossover, a spin) keeps his
  feet and the ball beside him inside the lines all the way through, not only where it ends. A
  body that runs into the man with the ball and moves him is no step of his: only his own feet
  count toward a travel, and the slide a contact leaves him with, until he has braked it out, is
  the contact's too (as a man pushed out of bounds is). Checked by: `a man with the ball bumped
  in the post slides on the contact's push, never his own steps`. Every way a man goes somewhere with the ball (a dribble to a spot, a
  drive, a drive off the catch) puts it on the floor before his feet go anywhere with it: while
  it is still in his hands, or once his dribble is used, his legs stop him where he is. A move
  with it in his hands (a fake, a post step) stops his legs under him, and he goes into one only
  on the steps he has left: his two steps at the speed he gathered it, then his pivot.
  Checked by: `a drive goes nowhere until the ball is on the floor, and with the dribble used never bounces it again`.
- In live basketball an offensive player off the ball never parks in the lane: he cuts through
  it, and leaves it the quickest way around anyone in it before his three seconds are up. Once
  he has picked his way out he keeps to it; only one that still gets him out in time turns him.
  How long a way out takes is given: his rated run to the nearest spot past the lane's line (his
  first step, the way he is already going), the bodies in the paint never played forward; his
  steering takes him round them on the floor.
- In live basketball every read of a man's run (a closeout, a contest, a lane jump, a charge, a
  drive, the time to foul late, a job's pace, who gets to a loose ball first) is his rated run
  there (his reaction, his first step to top speed, the way he was going), nothing played
  forward; on the floor his own steering, braking and facing run it. Where a man's legs have him
  a moment on (the spot his next bounce comes up at, where a jump for a rebound reaches from),
  where a move carries him (a shot's gather and release, a step-back, a spin), how far a coast
  takes him and where a body of theirs stops a run into a shot are all given the same way, in
  closed form: the run he is on turned into the one he asks for at his plant and stopped at his
  spot, the move's own path plus what he carries into it braked out, the two men closing straight
  on as they go. No read or bounce plays legs, bodies or a move a tick at a time. Checked by: `no
  step-forward reads: legs, moves and coasts are given in closed form, never played a tick at a
  time`.
- In live basketball every man going to the glass gets the one defender nearest him, his own or
  not: one defender to a crasher, never two. Of the men he is nearest, a defender boxes out the
  one who gets there first: a crasher on his back before a man still a sprint away. A man whose way to
  the miss comes through the defender, the defender's body on the man's line to it and nearer it
  than the man, is one to box out too: the inside is the defender's already. A man who gets to where the miss
  comes down before the defender does (one in under the rim already) has the inside and is going
  there too: he is the one to put a body on. So is any man who gets to where it comes down by
  the time it does, crashing or standing near it: he is in on it. A man the defender would only
  get to first is going there only once he heads in: one standing out at the arc is no man to
  leave the glass for. He stands a body's width in
  front of the man on his way to the ball, his back to him, and stays on him wherever he goes: a
  man on the move is on his way where he is going, a man standing on his way to where the miss
  comes down on average. A crasher drifting off to a long carom still has him in his way, to go
  through or all the way round. The box out starts on the hit: once he is on the man (within a step of
  their bodies meeting) and level with him or in his way to where the miss comes down (never
  from behind him), whichever way he faces, he puts his body on him and turns and seals in front
  of him from there; a person's box out the same. Not on him yet, in his way, level with him or
  beside him (up to a body behind his shoulder), he runs all out at where they meet rather than
  braking onto a spot in front of him, closing on the man's body no faster than he can stop at the
  hit; from farther behind him he goes round to that spot, moving with the man as it moves.
  Checked by: `boards: a defender beside his man steps into him to box out; only from more than a
  body behind does he go round`. He holds it, moving with him at any speed, as
  long as he is still on him and in his way, until someone has the ball or the miss is down on
  the floor. A miss down on the floor (or a loose ball) has no box out left: every man not
  getting back goes for it. A rebound with a man of theirs within 2 m to fight him for it he
  leaps for on the way up, a beat sooner and higher than waiting for it to come down to his
  chest; alone he may wait for it.
  Checked by: `boards: a miss down on the floor ends every box out and everyone goes for it; a
  fight for one in the air is a quick leap`.
  A box out is a rated fight for the spot, never a collision: the boxer never backs into the
  crasher faster than he could stop, the crasher never runs into his back, and neither steps
  round the other. Whether the crasher gets round him is one roll a shot for the pair: a quarter
  of the time against an even boxer, more as his offensive boarding beats the boxer's defensive
  boarding. A crasher who wins it goes for the ball and the defender races him to it.
  On the other team's glass every man rebounds 8 rating points below his offensive boarding,
  the defense's edge from the inside spot: in the box-out roll (about 15% for the same rating
  on both), his hands on a miss, the races to a loose carom and every read of the board alike.
  Checked by: `box out: no running into a man; getting round the boxer is a rated roll, offensive
  against defensive boarding`.
  A man boxed out gets no hand to a miss past the man on him: while the man boxing him is on him
  and between him and the ball, the ball is not his, however tall he is, until it comes down on
  his side or the man boxing him goes for it himself. Where a man reads he can get to a miss
  reads the same, and every picture of the board has the crasher who wins the fight get round.
  Checked by: `box out: a man boxed out gets no hand to a miss past the man on him; the read of the
  board has the same fights`.
  A defender who picks a man to box out keeps him for that shot, however the man moves after,
  and every read of the board has the same picks.
  Checked by: `box out: a defender keeps the man he picks for the shot, however the man moves after`.
  Checked by: `a box out stays on its man: a crasher drifting off to a long carom still has the boxer in his way`. Every read of a miss boxes out the same men in the same
  spots, and races each man to it from there as he steers. A man going after the miss of a shot
  in the air picks his spot (the one he gets to soonest against the other team, by its share of
  the misses) on his look, once a reaction, and runs to it until his next look; the shot let go
  or another shot is a new pick.
- In live basketball a man with the ball in his hands asked to dribble somewhere stays where he
  is until the ball is out of his hands on its first bounce: his legs never go anywhere with it
  held.
- In live basketball a passer weighs a pass by the shot the man has off the catch (caught into
  his catch-and-shoot, the same read a pass makes) as that man last read it himself on his own
  look; inside a what-if, with a man left out, or for the other
  team's eyes it is read afresh.
- In live basketball the lane a three-second count runs in stops at the end line: a man behind
  it (the thrower of a throw in) is never in it.
- In live basketball a ball knocked loose that the team that had it gets back is a recovery in
  the play-by-play: no turnover and no steal.
- In live basketball a man racing for a loose ball with a body in his way goes round it, in play
  and in every read of the race.
- In live basketball a shot run into a body goes up where he meets it. Bodies are read going on
  as they are going, and he carries on with what the collision leaves him.
- In live basketball a dunk goes up with one hand when a defender can get to him before it comes
  out of his hands, timed by the dunk's own release at his spring and pace.
- In live basketball the shot clock keeps the real game's resets: a try that hits the ring and
  that the shooting team keeps without a rebound (out off the defense, a held ball with the arrow
  its way) resets it to 20 in its front court; the throw-in after a technical's or a flagrant's
  free throws on the defense leaves at least 20; a try off the glass with the clock out is called once it is over without
  touching the ring. A try ends team control: an offensive rebound starts a new ten-second count
  and is never over and back. The ten-second count carries on only when the defense put the
  ball out or the offense keeps it on a held ball; every other stoppage, its own timeout
  included, starts it over.
- In live basketball the game clock stops at a shooting foul's whistle, and free throws earned as
  a period runs out are shot with nothing on the clock. A free throw counts when the ball goes
  through; a last one that misses the ring is a violation, the other team's ball at the free
  throw line extended. With 0.3 seconds or less on the game clock or the shot clock as play
  resumes from a throw-in or a free throw, only a tap can score. In a period's last 59.9 seconds
  a whistle right after a touch starts the clock takes at least 0.3 seconds off it. Off a missed last free throw the game clock starts with the first touch of
  any kind: hands on it, a tip, a fingertip or a ball off a body.
- In live basketball a pass is thrown where it meets its man on his way, its time in the air
  as far as that is, and he turns to where it is coming. A defender's hands go to a pass he has
  seen out of the hand, and the passer weighs each throw by whether a man can get a hand there
  before the man it is thrown to, going round that man's body when he is on his far side, the
  time it takes counted as loosely as a throw's own miss. Only a man square to a hard pass holds
  it; a hand reaching for it knocks it loose, and the passer counts a loose ball as either team's
  as likely. A pass nobody touches is the passer's turnover when the other team comes up with it.
- In live basketball a man weighing a drive weighs the drive, the stop and the pass it makes,
  never another drive after it: a man reads one play past his own. A defender who gets to a spot
  on the drive first is in legal guarding position there when he was already square to the
  driver, or got there a reaction early to square up; otherwise going into him is a block. A
  drive off a ball screen is the screen's own look, and a set's look counts the passes it takes
  to get there, each rated from where the passer and the man catching it will be then, their
  defenders gone with them. A set is weighed from its start with the man bringing the ball up on
  his own spot in it, never passing from where he stands, and a man coming off a screen set for
  him away from the ball has his man trailing him by as far as he runs while his man gets round
  the screener. A set waiting on a screen the screener no longer means to set is
  played on from reads. The set's entry gives way to anything the man with the ball reads as better.
  A man who stops a drive stands in front of it facing the driver and can go up at the pull-up.
- In live basketball a loose ball goes on its way until someone's hands take it: a man goes for
  it with the move whose hands reach it at that height, on time, or waits for it to come down.
  Every man reads the ball a reaction late: until he sees it change (a touch, a bounce off a
  body) he keeps going after it the way he last saw it go, and once he is in his move for it his
  legs take him to where that move's hands meet it. Men not going for a loose ball step around
  it at their feet as they would a body. A ball knocked out of a man's hands is a race for it,
  and both teams weigh a reach at the ball that way, not as a sure steal.
- In live basketball a dribbler pushes each bounce to where his legs will really have him when
  it comes back up, round the bodies in his way and stopped at a man he runs into. He chooses
  between a dribble out in front with either hand and the protecting dribble low at his hip
  away from the nearest defender, whichever keeps the ball farthest from every hand and body
  around him, counting anyone who can get to it while it bounces, with his body where his legs
  will have him then between them: a defender runs into that body, never through it, so a ball
  at the far hip is out of reach of a man in front. He reads the whole bounce, every couple of
  ticks of it, and the protecting dribble is a choice whenever a man is close or a hand can get to
  the bounce in front. When the run he wants would
  leave his bounce behind, his legs go to it, his hips opening to run when his stance won't give
  him the speed. A pass is thrown to the catcher's hands, out in front of him the way he faces to
  take it, and he stands for it with his hands there.
- In live basketball a dribble is lost only when the bounce comes up farther from his body than
  his arm reaches out from his shoulder, the same reach his run keeps it in, and a finish goes in less the farther from the rim it leaves his hand. A
  shooter's error in the speed he lets the ball go with grows with that speed, so a long shot is
  off by more than a short one beyond its longer flight. Between touches the ball, a shot or a
  pass, flies on its gravity arc alone, a formula, with no air on it. A shot leaves the hand with
  backspin, and the iron, the glass and the floor each turn the ball's spin as it slides on them, taking speed off a ball spinning into them. A shooter reads
  the man guarding him as closing out to the cushion he plays him at with the ball. Off a catch,
  away from the rim, a man goes up with his catch-and-shoot shot, a three behind the line and a
  set jumper inside it, in the read of the catch and in play alike: a fadeaway, a floater or a
  hook comes off the dribble. A person pressing shoot gets the shot
  worth most from where he is, or a finish when its gather takes him in to the rim and it is
  worth more. A
  shot's contest is every hand on it from a man facing the ball, put together, and the shooter
  weighs the same hands: a swing's while its reach is up, a man stopped near him with his hands
  up, otherwise hands at the chest. A man up on the shooter crowds it from any side, behind him
  too, as much as a hand hiding 40% of the rim with his body against him and nothing two arms off.
  A shot asks more of his body the farther it goes, and past his range his error grows fast, long
  and wide: an average shooter's open three goes in about 31% at the arc, 7% from 10 m and never
  from 15 m. Nobody prices a foul on his shot: every shot, a layup or a three, is weighed on its
  make, its miss and the board, never free throws, an and-one or a four-point play, by the
  shooter and by a defender weighing whether to go up at it; the referee still calls the contact
  there is (checked by `every shot is valued alike on its make and its miss: nobody prices a
  foul on his shot`). A shooter's forecast of
  his miss has each defender who gets to his own man first box him out, as the game plays it.
  A passer reads a defender's way to the lane as off by what the man could do before he reacts
  to the throw; after that the defender runs his best way to it, and nothing more is guessed. A ball off the glass above
  the ring with a chance to go in is the basket's (goaltending); one coming down short of the
  ring may be blocked. Holding shoot in the air never stops a jump: the shot goes when it is let
  go, or as he comes down.
- In live basketball, once the game clock in the second half or overtime is shorter than the shot
  clock, a basket is worth what it does to the team's chance of winning, the other team's trips
  with the time left counted in, whatever the margin: every margin carried through every trip,
  and a tie at the end an overtime.
- In live basketball the decision model values an ordinary change of possession at half a point
  and a live-ball turnover that starts a break at three quarters of a point. Either falls to
  zero at the period's horn. Checked by: `turnovers: a dead ball hands them a flat trip, a ball
  taken in play a run-out, nothing of either pictured`.
- In live basketball the offense shares one plan for each possession. A staff rotates through
  its call sheet, choosing sets that fit the defense and favor the called go-to player. Each
  set assigns routes and advances on court events, including a screen being planted, a
  receiver getting open, or the ball changing hands. A denied action gives way to spaced
  continuation, and the shot clock can send the team into its late-clock action. The
  possession plan keeps recent catches so a short return needs a reason such as a cut, an
  open shot, or getting out of pressure. A person's team uses spacing and support unless
  the person calls a set. The person makes their own decisions with the ball.
- The defense shares its assignments for the possession, including who stops the ball in
  transition, who takes each screen, and who helps and rotates behind the help. Zone
  assignments keep the areas covered as the ball moves. A staff can double its best opposing
  scoring threat inside the arc while the rest of the defense covers the outlet. Assignments
  carry through the windup. On release the defense can complete a rotation it has already
  assigned, and then close out on the receiver. Both teams' plans are saved with the live state and restored on a rewind.
- A person's Shoot where his spot gives a finish (a layup,
  floater or dunk, no meter) is a shot the moment it starts. Checked by: `playtest: held Shoot
  where the spot gives a finish (no meter) goes up as a shot and leaves his hands`. A computer man with the ball works his man with each fake (a pump fake,
  a jab, a pass fake, a hesitation) once a touch and with at most two dribble moves a touch (a
  combo); after that he drives, shoots or moves the ball. Holding it with a man close he rips or
  swings it through once a touch, as his man swipes once a touch. Checked by: `playtest: the man
  with the ball shows each fake once a touch and makes two dribble moves at most, never spamming
  them`. A person's team throwing in: the person plays the catcher and
  the ball comes in only when he presses for it (a pass, a bounce or a lob), moving his man
  round meanwhile; the inbounder never throws on his own read, idle help on or not and his stick
  still or not, the five-second count running meanwhile. Checked by: `playtest: a person throwing in calls
  the pass himself: moving his catcher round, nothing comes in until he presses for it`. Off the
  ball (neither man has it or is going for it) two men running into each other is play on, each
  keeping his space; only a blow far past a foul is called, the flagrant. Checked by: `playtest:
  two men running into each other off the ball is play on, never a foul`. The padded base under
  each basket, 0.8 to 3.2 m behind its baseline and 1.1 m to either side of the middle, is solid:
  a man stops at it as far as his body, slides along it and goes round it; the lines and out of
  bounds are as ever. Checked by: `playtest: the padded base under each basket is solid: a man
  stops at it, slides along it, goes round it`. A man who just passed weighs cutting for
  it back (the give and go) the moment it is caught. A defender reaches at a ball held as at a
  dribble. Whether a man bites on a fake is his own read; the man faking weighs only the chance
  he bites, from what he sees. The man sent goes on his own beat, a reaction late. The helper is never the man guarding the
  ball: a double is a second man on him, and if the man sent becomes the ball's own man (a
  switch) he goes back to guarding him. A reach at the ball is weighed as the
  engine plays it: the defender's own speed into the swipe, and a hand onto a held ball a held
  ball. Icing a ball screen puts the man on the ball on the screen's side and sends the ball away
  from it, where the screener's man drops to meet it. A team milking the clock works it down to
  ten seconds before it looks for a shot. A zone shifts to a pass a reaction after it leaves the hand, and a
  rebounder reads the ball one bounce at a time.
- In live basketball every choice is weighed as the points it brings less what handing the ball
  over gives the other team, and a hand-over is worth the other team's trip as its men read the
  floor: thrown in and brought up against a set defense, or taken live off a rebound or a steal. A miss is worth the
  board and the put-back or reset it brings; a turnover the steal's trip the other way.
- In live basketball a man sees the floor where it is and reacts to a motion a reaction after it
  shows itself: a passer reads the defense as it stands, and a defender reads a motion as it shows
  itself. A real motion and its fake look the same
  until they part (the pump fake holds at the set, the jab plants and comes back, the hesitation
  goes again), so until then it is his guess, and after it his eye's error against how far they
  have parted, smaller for court sense and larger against a good handle. A fake read as real draws
  the bite for as long as he reads it so; a real drive read as a fake gets by him until he sees it,
  and a man reading a real shot as a fake when it is time to go up holds until he sees it or the
  shooter leaves the floor.
- In live basketball every defender who can get a hand to a shot makes his own call: stay with
  his man for the board, or go at it (to the spot in front of the shooter, hands up, up at it or
  a swing from behind), whichever leaves the shot worth less, counting the board he gives up by
  leaving. The shooter weighs his shot against those same calls, a misread counted in.
- In live basketball the ball in the air runs into bodies: a pass, a shot, a miss or a loose ball
  that meets a man's legs, trunk or head comes off him, the body giving. Off a defender a pass is
  a loose ball and a shot is blocked; off a teammate a shot is a miss that never reached the rim.
  The referee takes one look at each contact: contact that gets harder is judged again against
  that same look, so it is called once it is clearly more than he lets go.
- In live basketball every read of a loose ball (a pass off a man, a strip, a lost dribble, a
  miss) flies it off the bodies in its way as the play does: a man who can't take it yet (before
  he has seen it come loose, in a move he can't leave, or a miss coming at his back) is in its
  way, and the race for it starts again from where it comes off him. Every read of where a man
  will be while he goes on as he is plays his own legs forward, never a straight line. A man
  going for a loose ball or a rebound keeps his feet inside the lines and reaches for one past
  them from there; a ball farther past where his feet stop than his hands reach is not his.
- In live basketball the same stretch from the same start plays the same, whatever was played
  before it: a flight the engine keeps (a shot's speed off the hand, how far a long or short
  release carries it) is worked out from the step it is kept at, never from whichever look asked
  for it first.
- In live basketball a pass knocked off a man is still a pass to everyone who hasn't seen it come
  off him yet: the man it was going to keeps going to take it in his hands as it comes, never into
  a rebound move he can't leave once he sees where it really went.
- In live basketball the passer reads a defender who sees the pass coming at his body, faces it
  and is free to move as getting his hands on it, as he does in play; only a man who can't (his
  back to it, too late to see it, stuck in a move, or a ball where his hands can't get to it, at
  his feet) is a body it comes off. A man turned from it gets his hands to it, in its way or
  reaching for it, only once he has seen it and turned to it as fast as he turns.
- In live basketball a receiver whose hands go up while the throw is still in the passer's hands
  turns to the ball where it is.
- In live basketball an inbounder's throw turns him to the man it goes to and he lets it go as
  the throw plays; he is never held turning back to face the floor in the middle of it.
- In live basketball a man near a line stops where his own plant stops him: a dribbler heading
  at a line, and a man running to a pass, leave the room their legs take to stop from the speed
  they carry. A jump for a rebound comes down where what he carries up takes him, and he never
  goes up in one that lands over the line with the ball; each man's time in the air is his own
  spring's.
- In live basketball a man standing out of bounds in the lane with his three seconds running out
  heads out of the lane first; its way out is inside the lines too.
- In live basketball a man whose hands just knocked a ball on (a fumble, a fingertip, a pass)
  can't take it back while it is still going away from his hands in the move it left them in; his
  next go at it, a new reach once he has reacted, takes it like anyone's.
- In live basketball a man a long lead pass is thrown over turns and runs to where it meets him,
  looking back over his shoulder, until he has only the time to turn back to it for the catch; a
  bounce pass that comes into his legs when he has seen it coming is his hands at it down there,
  as far off them as it comes.
- In live basketball the same read worked out again on the same tick is never worked out twice:
  how long a man takes to get somewhere and the run he takes there are kept for the tick under
  everything the read reads (where he is, how he is going, what his legs were last asked, how
  fresh and steady he is, the bodies he steers round, the spot and how he means to get there),
  so a kept answer is always the one a fresh read gives; a shot's make window is cut in slices
  once and every chance read off it shares them. Checked by: `a read of a man's legs worked out
  once a tick for the same man, spot and floor is the one a fresh read gives, every time over a
  stretch of play` and `a make window is cut in slices once and kept: every share along and
  across it is the one slices cut afresh give`.
- In live basketball the team update assigns jobs from one floor snapshot. Each player reacts
  on his own beat. The ball handler considers the shot, drive, and passes that are available
  in the team plan. Shortlisting uses court position, readiness and pressure before the
  detailed forecasts. The pass he throws uses that same forecast. Reads on the same floor
  share the movement, ball flight, contest, and catch rules used in play. On a throw-in
  the handler evaluates the available outlets and the catch, and the final look can use
  any legal teammate. The call to foul to catch up late is
  made afresh every time it is asked. A defender who can't
  get a hand to a shot by the time it goes makes no call on it. A block timed on a drive reads only where and when the finish
  goes up, never what it is worth. A drive read by anyone but the driver (help, a reach,
  teammates) takes the driver's own price of the finish at the end of it, read on that floor,
  never a shot forecast of its own. All ten
  decide from the same moment of the floor: none sees where another is moving to on the same
  tick. The help on a drive is the defense's one call (the weak-side man who gets in front of it
  first), meeting it at the first spot on its line he gets to before the driver; a rebound or loose ball is chased by a
  man who gets there in time, or first of his team. The look each man gives his team next is read
  through the pass that would get it to him, its risk counted. How far a fake has parted from the
  real thing is the faker's own body: his spring off the floor for a pump fake, his legs' speed
  after the plant for a jab or a hesitation. A dribbler's legs follow the bounce, the lines
  included, and his push sends it where they will have him. A turn costs only the speed a man's
  facing holds back on the way round. A called post action uses the post player within his
  legal footwork and the space the defense gives him.
- In live basketball each man reads another where he is: how he is moving, which way he faces and
  how high he is, and the move he shows a reaction after he shows it. The offense pushes when it has a transition advantage
  and moves into a half-court action when that advantage closes. The next set step advances
  when its route or coverage trigger happens. What losing the ball costs is the run
  the men losing it see their own men getting the other way. The men of the shooting team who get to
  where the miss comes down in time crash, one to three of them, and the rest get back. A man boxing out moves his feet as fast as his stance lets him, and the man he
  boxes meets his body rather than walking round it. A defender's skill on a
  contest is where his hand lands, never a multiplier. A man standing for a pass steps to meet
  it. How each man misreads another's quickness lasts the whole game. A man who has used his
  dribble weighs keeping the ball as the best of his passes, never as his own shot alone; a loose
  ball his team comes up with is the trip going on with a fresh dribble.
- In live basketball a man holding the ball has the two steps his speed gives him, counted by the
  ground his feet cover; after that the foot he came down on is his pivot, and lifting it off its
  spot is a travel. A dribble move's cut is a push off the plant foot toward his top speed that
  way, the foot down as long as his plant takes to turn him, never an instant change of way. A man
  in a move that doesn't carry him brakes as hard as his plant does on the floor, never by a fixed
  share of his speed. A man going to a spot brakes into it the way his legs brake a tick at a
  time, as hard as his plant goes as fresh and steady as he is, and stops on it: no margin short
  of it and no stopping a little way off. A reach at the ball is weighed with the defender's own hand error, and a
  pass or a drive past a man with the passer's read of him a reaction late.
- In live basketball a person's shot meter is as wide as the shot is forgiving: a perfect release
  lands within an eighth of the shot's window of where he meant it, a good one stays in the
  window, so a steady shooter, open and set close in, gets a wider meter than a contested pull-up
  three. Timing never beats a man's own release: let go off the top of his push the ball comes up
  short by the square of the miss, on top of his own error. A move out of a size-up starts at its
  change of hands, its wind-up already done. A person's defensive slide is his body's own slide
  speed.
- In live basketball the inbound plan reserves an outlet and spacing routes. Against a press
  it assigns a second outlet. A called inbound play runs its authored cuts and screens.
  Pressing defenders coordinate who traps, takes an outlet, and protects the rim. All ten
  decide from the same moment of the floor, the ball's man last. Inside a forecast of a forecast, a miss's board is read in rough (the release to the
  metre), never played out again.
- In live basketball a basket counts once the ball has gone down through the ring from above it.
  A hand that gets onto a held ball is a tie-up: the stronger pull wins it, the ball ripped out
  into the defender's hands or kept by the handler, and two pulls about even are a held ball for the
  arrow. A contest is how much of the rim the hands hide from the shooter's eyes, each hand as
  wide as it looks where it is against the rim as wide as it looks from there, so a hand behind
  him or beside his head hides none and a hand right in his face hides it all. The shooter aims
  at the rim he last saw, so a rim hidden as the ball leaves costs him only the part of his aim
  he still takes then: a fully contested set shot goes in about three times in four as often as
  an open one. A shot laid in or put up close (a layup, a finger roll, a reverse, a hook, a
  floater, a tip or a putback) leaves a hand that lays it off the glass or over the ring, and
  where and how softly it lets go is off by the same amount however close he is, set by his
  finish rating: an average rotation finisher lays one in from a stride out about seven times in
  ten open and about half fully covered, a hand or a body on him hurrying it. A shot costs a man
  little more error until it asks most of the fastest he can put a ball up: a three from the line
  barely, a heave several times over. A fadeaway leans off his line and goes in less than a
  pull-up from the same spot. A defender's jump at a shot loads a fifth of a second before he
  leaves the floor, as a shooter's does: one who reacts to a quick release is late to it, so a jump
  shot is blocked only on an early read or with a hand already there. A dribbler protecting it
  pounds it low about four times a second. A man holding the ball in both hands pulls with both
  against a reach's one. A passer reads the hands a man already has up (in his stance, a contest
  or a reach) as on any pass through them, seen or not, as they are in play, and a man turned
  away from a pass as taking it off his body until he has turned to it. A dribbler reads a
  defender going at his bounce as going round his body to it, never through it or stopped at
  it. A man's body is his two legs up to his hips, set apart as his hips are, his trunk
  to his shoulders and his head: a low dribble or bounce pass in front of his legs goes by. A
  man boxed out is held a body behind where the man boxing him gets to on his way to the ball. A
  forecast of a trip still to come prices a miss or a lost ball off that set's floor as a set trip
  for the other team, never the break the floor shows now, and its closeouts start a reaction
  after the throw. What handing the ball over costs is the flat point, never the look we have
  right now. A defender off the ball, and one beaten down the
  floor getting back, goes with the spot he plays off his man as his man carries it, never
  easing up to stop on it, and the forecast weighs him at the spot he plays, going as it goes.
  Picking a man up in the back court, he gives ground as fast as the man comes at the rim.
  In transition every defender runs straight at his own man, to a step and a half in front of
  him toward the rim and going with him, never to the rim first while his man is out at the arc;
  nobody trades men on the way down the floor. While the ball's own defender isn't back in front
  of it, the nearest man back stops the ball, only until its own man gets back. A man getting
  back on a shot goes at a sprint. A
  defender going to box out a man meets him body to body, never stepping round him and never
  running into him, and the man he is going to meets him too while the ball is up: neither goes
  round the other (the box out's roll decides who has the spot). A shot no
  fake looks like (a layup, a dunk, any shot off the dribble but a jumper) shows itself whole at
  once, and a man who has seen a drive coming at his rim times his jump on his read of where and
  when it goes up, as the driver's forecast and his read of a finish he goes up with now both
  read every man of theirs, the man on him too. A screener commits to his spot once he is a reaction from it, where the defender is going
  by then as he sees him go, and plants there. A reach is weighed against what its miss leaves:
  the man with the ball reading his shot, his drive and the ball going on with the reacher a
  reach's length late on all of it. Each hand lands
  off where the defender puts it by his own miss, drawn once as the shot goes; a forecast of the
  shot reads every way it can land. A defender's hands are up only in a move that holds them
  there: going up at it, set with his hands up, or sliding in his stance, and the man on the ball
  gives ground in a slide. A grab is the
  grabber's pull, as strong as his legs and arms, until the man has had a reaction to tear away;
  it moves each man by his own weight and is judged by the speed it changed him by. A swipe comes
  as fast as the reaching arm swings, and a handler's hold is his hands' grip, two on a held
  ball and one on a dribble, as strong and steady as he is. Away from the ball contact counts on a
  man who could get to the ball (or where a miss or a loose ball comes down) by the time it can
  next be played, or the man a pass is going to; a teammate of the man with the ball is in it
  only as the man it is thrown to (standing beside a rebounder is no play on his ball); on anyone
  else (a man cutting or screening too) it is incidental unless it puts him off his feet. A man's misreads are errors of the eye: where he sees
  each other man is off by a share of the distance, more outside where he is facing. A miss comes
  off the rim the ways the shooter's own spread sends it, and the board is forecast from those.
  Screens, coverages, cuts and the press last as long as their action does, never a set time, and
  a drive is read against the man actually guarding the driver. A defender leaves his feet for a
  pass, or reaches, when what it wins beats what the offense gets with him gone from his man.
- In live basketball the ball is dead at the whistle and the horn: nothing that leaves a hand
  after it counts, and a shot already in the air plays out and counts if it goes in. The period is
  over only once that try is down: until then the men watch the ball, and the winners' and
  losers' reactions (and the walk to the benches) come from the score it ends on.
  Checked by: `basketball: a shot in the air at the horn plays out and counts, nothing leaves a hand after it`.
- The live basketball box score agrees with its play by play: a steal is credited when the
  defense comes up with the ball, and every try, rebound, block and turnover is an event.
  Checked by: `basketball: chained stretches with nobody at the controls always reach a dead ball, and the box score agrees with the play by play`.
- In basketball a player's speed comes out by position (point guards quickest, then shooting
  guards, small forwards, power forwards and centers slowest), follows his overall only half as
  far as his other ratings do, and grows none to two points a year in college (a third with a
  training focus on it), never from the rest of his growth. On the live floor a speed of 40 runs
  about 7.3 m/s and a 90 about 9.5 m/s. Checked by: `speed: guards come out quicker than bigs, it
  follows overall halfway, barely grows, and runs a wide range on the floor`.
- Both basketball engines, the live one and the ratings sim, play to the real college game:
  pace, scoring, shooting, free throws, turnovers, rebounds, assists, steals, blocks and fouls
  land on the real league's rates, and neither is tuned to the other.
  Checked by: `a real game: the person's scheduled game, left before the tip, played by the staffs
  and kept` and
  `a season lands on its measured numbers`.
- The basketball ratings sim plays each possession from the matchup on the floor: each team's
  shooting, finishing, ball security, free throws and boards against the other's, measured against
  the season's average matchup, so an average matchup plays to the real college rate and the real
  spread of talent gives real margins. Over a game the score ends where the matchups say it will:
  a lead only pulls the leader back once it runs past what the matchup expects by that point. The
  ball goes to players by their role (a point guard runs the offense and racks up assists, a big
  takes the boards), and the fouls away from the ball land on the real per-game count. A
  full-court press forces more turnovers, but the offense that breaks it draws more fouls and gets
  a better shot, so on average it costs the side that presses.
  Checked by: `the press has a cost, players foul out, coaches matter, prospects test the waters` in `tests/hoops-depth.test.cjs`, `a game ends on average where the matchups say it will: the scoreboard's pull never drags the better team back` in
  `tests/hoops-rotation.test.cjs` and `a season lands on its measured numbers` in `tests/hoops.test.cjs`.
- In live basketball every outcome at the ball is what the bodies do, never a league rate. A shot
  goes in or out as the ball flies: the shooter's release is off by his own error (his rating for
  the shot, the speed the range asks of his legs, the top of his jump when he shoots in the air,
  how fast he is moving, how his hand turns as it lets go, his hands finding the ball on the move
  off the dribble (a pull-up is never a set shot), a person's timing), aimed at the rim
  as much of it as the hands leave him to see, the knock any contact puts into his arm before it
  goes and, once a bump has him stumbling, his balance, and the rim and the
  glass decide. A body of the other team in his way stops him short of his spot: he goes up
  against it, in the forecast as in play. Free throws are his touch at the line, alone. A hand at the ball lands off
  where he puts it by his own error: of every hand on a shot the deepest past its middle blocks
  it, and each one short of that tips it; a
  strip when what it gets of the ball beats the handler's hold; a steal when it gets far enough
  onto a pass for how hard it comes; the deepest hands take a rebound, and two onto it tug for
  it. A catch or a dribble gets away when the hands miss it by more than they close on. A team
  well ahead eases off and the team behind
  plays harder. When a staff's chance of winning can't move either way, it empties its bench;
  a person's team that is behind keeps its players in.
- In live basketball a dunk or a layup counts as one only when it is let go at the rim; from
  farther out it is judged as a runner. A heave from far behind the line almost never goes in.
- In live basketball an assist is a pass the scorer shoots off within two and a half seconds,
  after at most two dribbles.
- In live basketball a team is in its front court once both feet and the ball are, and back in
  its back court the moment a foot or the bounce touches it. A three needs both feet behind the
  line, none on it. A dribble bouncing on or over a line is out. A man with the ball keeps his
  feet and the ball beside him off the lines the way he keeps his feet in bounds: inside the
  sidelines and baselines while he dribbles, and in front of half court once his team has had it
  there, slowing at a line as he would to stop short of it. A man standing for a pass steps to
  meet it only until his hands go to catch it; up in the air for a lob he takes it where he is.
- In live basketball the ten-second count in the back court goes on when the same team throws the
  ball in again from its back court after the defense knocked it out, or after a held ball it
  keeps on the arrow; any other stoppage (its own timeout, a foul, a double foul) starts a new
  count.
- In live basketball each thing a man does on the floor has its move, where it happens. A held
  ball ties both men up over it as the whistle goes; a bump on the man dribbling that cost him
  something shows him absorbing it and his man bodying up (a touch that cost nothing shows
  nothing); a man fouled away from a shot takes the contact, a stumble when it took his balance.
  The man with the ball also has: the in-and-out (a crossover's look with the ball kept in the
  same hand), the retreat dribble (a step and a half back off his man, planted to go again out of
  it, no cut out of it), the up-and-under (a pump fake in the post, and with his man in the air
  the step through under him to the rim), the pass fake (the ball shown to the man he would
  throw to and brought back: the man guarding that man closes out to him through it, so it is
  worth what that close-out opens), the behind-the-back pass (round his back, with no turn, only
  to a man beside or behind him), and the rip-through and swing-through (a held ball taken low
  or high across him to whichever side leaves it farthest from a hand coming to it). A tip off a
  rebound goes the way his team comes up with it most, on to a teammate when that beats tapping
  it out. A man saving a ball headed out of bounds goes up after it and throws it back in to the
  man of his nearest it inside the lines, as he sees him, before he comes down. The man guarding
  the dribbler never hand-checks him. Each is chosen where it is worth most, the computer's as the
  person's; a person gets them with the stance button held (the flicks for the dribble moves,
  the up-and-under and the rip and swing; pass for the pass fake and the behind-the-back pass).
  The three officials are on the floor: each runs to his place by the ball, faces the play,
  gets out of the way of the men playing, and signals what he calls (a foul, a held ball, the
  ball out or a violation pointing the way it goes, a three tried and a three that goes in).
  Where they stand and look never changes a call: contact at the line is a foul.
  Covered in `tests/live-hoops-moves.test.cjs`.
- In a conference or national tournament, a person whose team has a bye can still go to its next
  game: the days before it play first, and the game is ready once the opponent is set.
  Checked by: `tournament games: the days before a round play first, and a live result moves the winner on`.
- A football game can be played live from Quick Game against the computer: the person plays one
  player at a time on both sides of the ball, calls every play from the call sheets (the staff
  calls the computer's), and the match keeps the score, clock, downs and stats the same way it
  does for the ratings sim. The coin toss is called; the winner receives, kicks or defers, and on
  a defer picks the goal. Before the first overtime the visitors call a second toss; its winner
  chooses offense or defense first in the odd periods and its loser in the even ones, and a staff
  with the choice takes defense. Neither sport locks the person to one player: there is no lock as a
  control mode or as a camera.
  The crowd is a real stadium crowd, heard the whole game and as loud as it is big (a neutral
  site sounds half full of each side): it roars through the open, rises on a live play, hushes to
  a murmur while the home offense is at the line, is loudest at the line on the visitors' third
  and fourth downs, and roars on a big play. The game's Sound setting turns every live sound off
  or down.
  Checked by: `a whole game plays live snap by snap to a final, and every snap replays from its inputs`.
- In solo Quick Play, the person can edit their school's football depth chart or basketball
  starting five and 200 regulation minutes. The next game uses those choices for that school.
  The computer sets its own lineup. Basketball staff subs work toward the chosen minutes at
  legal stops. Football substitutions follow the selected spot on the next matching snap.
  Checked by: `quick football depth edits reach the next snap without changing a school roster`
  and `quick play: basketball opens a live game with both selected schools`.
- A school's own scheduled football game (the regular season, a title game, a bowl, the playoff
  or the FCS playoff) can be played live, or simmed; playing live is the only way a person plays
  a game. A game against another league member is played online against them. It is the full-length game, with the same rosters,
  depth, schemes and staffs the season plays with. The other sideline's staff calls its plays
  and manages its clock: in the second half a staff the clock works against stops it, on defense
  once the offense could run it out on the downs it has left, on offense once the time left is no
  more than its timeouts cover at a hurry; at the end of the first half an offense that can still
  score stops it in that time too; it ices a person's kick that decides the game with too little
  time left for the timeout to buy it a drive. A person's timeouts are only theirs to call.
  The person calls from their own school's book: a play or a defense their call sheet doesn't
  offer can't be called.
  Checked by: `late in a game the staffs use their timeouts; a person calls their own` and
  `a record that could not have been played is refused`.
- A game played live goes into the season the way it was played: the season plays the game
  again from its kickoff with the person's calls, inputs, timeouts and flag choices, and keeps
  that score and box score, so a league takes a member's game without trusting their device. A
  record that could not have been played is refused, and so is a game between two league
  members played live by one of them.
  Checked by: `a scheduled game played live goes into the season as it was played`,
  `a record that could not have been played is refused` and
  `a game between two league members is never played live alone`.
- Sim to Halftime and Sim to End hand the rest to both staffs on the live engine, and a record
  that stops short (a person who left an online game) is finished the same way.
  Checked by: `the staffs finish a game the person leaves unfinished`.
- A game quit part way (Quit Game, or the app closed) is never kept and never goes into the
  season: it stays unplayed, and the next Play Live starts it fresh from the kickoff. Only a
  game played to its final goes in; until then nothing waits on it, and a week that moves on
  without it plays it like any unplayed game. The same holds in basketball.
  Checked by: `a game record plays back to the same match at every dead ball`.
- In live football pass protection holds about three seconds; past that rushers get free fast,
  so no passer holds the ball for long. A carrier still up a minute after the snap is ruled down
  where he is.
  Checked by: `a game held on the stick fits the league and plays back the same`.
- In live football the staff's offense holds at the line for its count before it snaps, whoever
  is on defense: its passer goes on his first sound or a beat or more of cadence after the set
  (a beat about 0.7 seconds), mixed so the defense can't time the ball, the hard count more often
  on third or fourth and short and the more that defense has jumped offside today (never when his
  own line is likelier to go early on it than to draw the defense), and never one that runs the
  play clock out; a throw pressed a moment before the passer can throw goes once he
  can. In overtime both teams attack the same end.
  Checked by: `against a person on defense the offense holds at the line for its count before it snaps`
  and `in overtime both teams attack the same end`.
- In live football a tap on a receiver's button throws a bullet, a hold a touch pass and two
  taps a lob; a kick is one strike whose power and line come from the gesture.
  Checked by: `a tap on a receiver is a bullet, a hold a touch pass and two taps a lob` and
  `a person kicks with one strike: the kick goes up on the swipe, graded by its line`.
- Live basketball stretches with nobody at the controls always reach a dead ball.
  Checked by: `basketball: chained stretches with nobody at the controls always reach a dead ball, and the box score agrees with the play by play`.
- A person's jump shot and free throw are timed: let go off the top of his set point, the ball
  comes up short by the square of how far off it he was, and holding on past it is a late
  release. Timing never tightens his own release. A tap is a pump fake.
  Checked by: `basketball: a release is graded against the meter, and holding on past the set point is a late release`
  and `basketball: a person shoots his own free throws, timed against the meter like a jumper`.
- A shoot or pass input can wait up to 16 ticks while the intended player receives the ball or
  finishes a move. The input keeps the selected receiver, aim and time the button was held. The
  player uses it as soon as the move is legal. A turnover or stoppage clears it.
  Checked by: `basketball: a target pass pressed during an incoming catch keeps its receiver and aiming through rollback`,
  `basketball: a buffered shot distinguishes a tap and a hold, and starts the meter at the gather`
  and `basketball: a buffered command cannot survive expiry, possession loss or a dead ball`.
- A pass or shot publishes the actual release point and tick. A catch publishes the receiving
  player and the tick the ball is secured. Live poses, camera framing and replay use these same
  records.
  Checked by: `a pass publishes the actual flight and catch anchors and replays them from its windup`
  and `a shot publishes the gather and the physical release at the same tick as the ball`.
- When a planted screener stops a defender in a square hit, the shared contact starts the
  defender's recovery and the screener's brace. The screener keeps his feet set. Both players keep
  their movement along a glancing contact.
  Checked by: `a square planted screen resolves one contact and keeps its paired recovery on rewind`,
  `a glancing screen keeps the defender on his feet and a new contact starts after separation`
  and `a moving screener does not gain a planted reaction by stopping in the collision`.
- A timeout and an intentional foul take a short hold. A team calls a timeout with the ball in
  its hands or at any dead ball (before either team's inbound, before or between free throws),
  and only while it has one left. Play comes back as it would have: the same inbound, or the
  free throws still to shoot.
  Checked by: `basketball: a timeout and an intentional foul need a short hold, so a tap never calls one`
  and `basketball: a timeout at any dead ball: before the other team inbounds, and between free throws`.
- A throw-in goes to the point guard, who comes to the ball (in the front court back toward half
  court): the inbounder holds while the point guard is still coming to the ball, then throws to
  him, unless he would likely lose it (picked off more often than not, or no way to get it to
  him): then he waits on him to come open while the count leaves him another look, and on his
  last look throws to the best man he reads. Letting the
  throw go in, the man on each man it may go to plays off him out of its lane: never within his
  reach of the line from the inbounder to his man. Only in the last minute of the second half or overtime does the staff
  draw up an inbound play, under its own basket or from the side in its front court: the one
  whose looks are worth most, or from the side the ball in to the point and the set when no play
  beats that; there the inbounder holds while a cut the play still has to run gets a man
  somewhere surer to throw to before the count is up. A person can call any inbound play from
  the side or the baseline at any time.
  Checked by: `a throw-in with no play drawn up goes to the point guard unless he would likely lose it, nobody up on the inbounder or in a lane: held while the point guard comes open`.
  For any front-court throw-in the four on the floor start at their spots in the called set,
  each defender a step off his man toward the rim, so the set runs from the first pass. The
  referees stand at their spots from the opening tip on.
  Checked by: `basketball: calls are inputs, applied on their tick, and anything unknown is dropped`.
- With idle help on, the AI plays a person's defender, and throws in a person's inbound once the
  count is on, after they have touched nothing for half a second, until they move again. With it
  off, a person's inbound waits on them.
  Checked by: `basketball: idle help plays a defender his person has stopped steering, and only with it on`.
- A live basketball game opens with a jump ball (the official's toss and the tap fly, bounce and
  roll like any ball), the ball tapped only once it has topped out, by
  the first hand up to it, to the teammate with the most time on the man nearest him (every man
  of theirs counted but the jumper still in the air), and live
  from the tap; the
  team that doesn't come up with it gets the possession arrow and the second half starts with it.
  A tap nobody takes before the ball goes dead (out of bounds, a whistle) is the team given the
  ball's first possession, and the arrow goes to the other team. It is nobody's turnover, since
  no team had the ball.
  A held ball before either team has had it is jumped again, by the two men tied up. Overtime starts with a jump ball too,
  and the arrow carries on where it was. Teams switch ends at halftime, team fouls reset, and each
  team has three 30-second timeouts and one 60-second; it carries up to two of the 30s into the
  second half (and the 60 if unused), uses a 30 first while it has one, and gets another 30 each
  overtime. Media timeouts come at the first stoppage at or under 16, 12, 8 and 4 minutes of each
  half (never a made basket, where the clock runs), one mark at a time with the clock running
  between two. A team timeout at or after a mark, or in the 30 seconds before it, stands in for
  it, except the first team timeout of the second half. Overtime is five minutes from a jump ball.
  Checked by: `a real game: the person's scheduled game, left before the tip, played by the staffs
  and kept`.
- Subs come in only at a dead ball that allows it: not after a made field goal; on a personal
  foul's free throws before the last one (and after a made last one), not before the first
  unless there is a timeout; before a technical's or a flagrant's. A man taken out comes back in
  only once the game clock has run since.
  The staff subs a CPU team itself; a person's team gets the staff's suggestions unless its staff
  subs on its own, and a man with five fouls must be replaced before play goes on (a foul-out at
  a timeout or the half too). A man who fouls out leaves at the next stoppage of any kind, after
  a make or between free throws as well, and then only he can be swapped.
  Checked by: `the game runner: a person approves the staff subs, and a foul-out waits on a choice`.
- A staff plays its rotation first: each man's minutes over 40 from the rotation. At a dead
  ball a man who has played a stint (the four minutes between media timeouts) more of his share
  of the game so far than a man of the bench owed his comes out for the man of the bench owed a
  stint more than him who fits his spot best. Ratings, fatigue and fouls decide only inside the
  rotation: no swap brings in a man still past his share, or takes out a man owed a stint more
  than the man coming in.
  Checked by: `staff: its rotation first, a man a stint past his share for a man of the bench
  owed a stint more; stamina and ratings only inside it`.
- Inside its rotation, a staff subs by ratings, fatigue and fouls: at a dead ball it weighs every man of its five
  against the man of its bench worth most at his spot, each man's worth his fit there (overall,
  position, stamina) as much as his legs have left, and the chance each of the two fouls out over
  the next trip each way: the fouls he has left to five coming at the rate a college man fouls,
  his own count so far only in how many he has left. It pictures nothing on the floor for
  it, the last trip of the game too. At a
  dead ball (never after a make) it makes every swap that raises its chance of winning, the most
  first, each man of its bench in for one man. A fouled-out man always comes out. When its chance
  of winning can't move either way, the bench plays out the game by the rotation's shares, except
  for a person's team that is behind.
  Checked by: `staff: a staff swaps by ratings, fatigue and fouls the whole game, picturing nothing`,
  `audit: a staff rates a swap for every man of its five and the game makes each one that
  helps`.
- A person plays their own scheduled basketball games live: season games and the conference
  and national tournaments, when the game's week or round is up. Solo play moves the calendar to
  the game's day first. A commissioner doesn't play games, and a game between two people's
  schools is played from both programs' plans. The world builds both teams and replays the
  person's record to keep the result; a record left partway is finished by both staffs. Sim to
  Halftime and Sim to End hand the game to both staffs on the live engine. A game left partway
  stays on the device until it is finished.
  Checked by: `a real game: the person's scheduled game, left before the tip, played by the staffs
  and kept`,
  `a league member plays live: the league replays the record; a member’s own game only` and
  `tournament games: the days before a round play first, and a live result moves the winner on`.

- In live football the ball handling is video-game assisted for every man, a person's or the
  staff's alike: a pass that comes within a man's arm's reach and a stride is pulled into his
  hands when he is turned to it (one coming head on he meets), a step past that it is not (a
  defender once he has gone up for it: a ball flying by a rusher on its way out is not his); a
  snap and a pitch in reach are always clean, with no roll on the hands; a man running along the
  sideline is kept inside it, and only a run straight out takes him out; a catch at the sideline
  counts once the feet come down in; a move pressed in the middle of another goes as soon as that
  one ends; and a tackle in reach of the carrier starts whichever way the tackler is turned. What
  is lost or beaten comes only from the other side and the rating rolls. A defender's hands on a
  pass thrown to someone else are his own, as the passer pictures them: as long as he has had
  the ball in his eyes, as square as his chest is to it, and as far out past his body as it
  comes; a pick is a man set for it with his eyes on it, and late or reaching hands knock it
  away. The man a pass is thrown to catches it by the same rule the passer reckons his catch by:
  his hands go and meet it, as far out across as the throw's miss put it of all he can get to
  (his catch's reach and his legs across in the time he has had it in his eyes), and set as long
  as he has had it in his eyes (from his hands up for it, when they were up before the throw); a
  ball knocked off its line his hands meet where it is. Across the hands ratings a ball on a
  man's hands drops about as often as college catchable balls do (one in twenty): a 75 keeps about
  96 in 100 at the chest, fewer stretched, high or at the sideline, the surest hands all but every
  one.
  Checked by: `a catch is made by the rule the passer reckons it by, and the hands ratings set how
  often a ball on them drops`, `a pass in a man's arm's reach is pulled into his hands, a step past it is not`, `a
  defender's hands on a pass thrown to another man are his own: as long as he has seen it, as far
  out as it comes`, `a
  snap and a pitch in reach are always clean`, `a man running along the sideline stays inside it;
  only a run straight out takes him out`, `a move pressed in the middle of another goes as soon as
  that one ends`, `a tackle in reach of the carrier starts whichever way the tackler is turned`.

- In live football the reads of a runner's lanes, a rush, a cushion and a kickoff are given from
  the ratings, never played out: a pile on a held runner goes on at the speed the hit leaves the
  two at, his legs driving it against the tackler's (as far as the tackler faces back against
  him, else his weight sat back on him), over their two weights, till it stops or the tackler's
  pull tips him over his braced feet; a rusher's race round a blocker is the ground left over the
  rate his lean gains it against the blocker's mirror, where he is and where he is by him; a deep
  man's cushion is the most the receiver's run gains on his backpedal and turn, both runs built
  up by their legs; a kicker's time to the ball is his run to it. The offense's own steps (the
  snap, the drop, the mesh, the routes, a screen's way out) are its own play, which its men know.
  Every given run is on the one law of a man's legs as his stride plays it: their push fading
  toward his own top speed, never under its least, and held to what the footing grips. A run to
  a spot to set there is given the same way, his stop at his plant at its end.
  A kick before it is kicked is given to the men reading it, never flown: it comes down as far out
  as the kicker swings it, gravity bringing it down and the air slowing it along the ground, so
  its hang is given too. The punter picks his angle off it and his leg at each angle, the rushers
  time their leap off its way, and an AI kicker leans into the wind by the push the wind gives
  the ball over its hang (twice as much along its way as across it), off by his margin. A
  returner's time to get under a punt or a kickoff, and the pace he goes at to be set there, are
  his run to the spot and his stop, given. A throw with all his arm takes its time along the ground
  as every throw's read has it. Whether a tackler's arms get to a man is given: his legs into the
  tackle's lineup on the man (the man going on as he is seen), a dive off the ground at the speed
  his run has then and the spring of his legs, his body turning as fast as it turns; a man
  running straight into him is met where his way passes nearest, as nobody runs through a body.
  Only the real ball flies a tick at a time, and the throw-range and kick-carry tables are worked
  out once per arm or leg and the day's air.
  Checked by: `the reads still forecasting are given: the pile, the throw, the race round a
  block, the cushion, the kick`, `no read on a kick or a return, a tackle or a throw with all his
  arm plays anything forward`, `a man’s run to a spot and set there is given near his legs
  stepped there and set`, `a punt as its men read it comes down as far out as he swings it, its
  hang given`, `a man running straight into a tackler is met by his arms: nobody runs through a
  body`, `the ground a man running at a deep man gains is given near the run of their legs step
  by step`, `a pile on a held runner is given from the two men's drive and
  weight: a stronger runner takes it farther`, `a deep man's cushion is given in closed form,
  close to the two run out a step at a time`.

## Player ratings

- Opening rosters and new recruiting classes use the same playable rating scale. Across full opening
  rosters, the freshman-to-senior targets are 75/79/83/87 in the Power Four, 71/75/79/83
  elsewhere in FBS, and 67/71/75/79 in FCS. Men's basketball targets the same first two bands
  using basketball results for school strength. A school's football division has no bearing
  on its basketball talent. These are class averages; individual growth depends on the player,
  coaching and remaining potential.
- A two- or three-star football prospect can be underestimated. His published recruiting grade
  stays with him even if his true ability and ceiling rival a blue-chip recruit's. The same
  rule applies to past signees when building opening rosters.
- A basketball roster can concentrate talent in a veteran scorer or playmaker. The strength
  target covers the full minutes-weighted rotation, including that veteran.

- Every player carries his sport's full set of ratings: 29 in football (`ratings.ts`: physical,
  passing, ball carrying, receiving, blocking, defense, kicking) and 19 in basketball
  (`hoops/types.ts`: close shot, dunk, post, mid-range, three, free throws, passing, handling,
  both rebounds, perimeter and interior defense, steals, blocks, speed, strength, vertical,
  stamina, basketball IQ). The ratings are the truth about a player: they are what is stored,
  what grows and what the editor sets.
- Each sport has one table of skills (`ratings.ts`, `hoops/skills.ts`): a skill is the blend of
  ratings one moment of a game is about (zone coverage is zone coverage, play recognition,
  awareness and speed; finishing is close shots, post moves and dunking). The game reads players
  only through skills. Each position's job is the skills it asks for and how much each counts,
  and its overall is that job spread over the skills' ratings, so the overall counts exactly
  what the game reads and the two can't disagree. The same rule in both sports; the overall is
  never set on its own.
  Tested by `every rating set blends into the overall, and each position counts its own ratings` and `the games read players only through skills` in `tests/player-ratings.test.cjs`.
- A new player's ratings are drawn once around his level (`rating-core.ts`, shared by both
  sports): a rating his job leans on sits at his overall, one it never asks for sits far below,
  and the rest in between by how much the job uses them; then his build (a heavier football
  player is stronger and a step slower) and his own spread. Recruits carry their ratings from
  the day they appear; a transfer brings his.
- A year's growth goes into the ratings: most into what his role asks for (in football the
  scheme's version of his position, or his Focus), a little into everything, with some
  individual variation, scaled so his overall rises by the year's growth. His ceiling caps his
  overall. The strength program's extra muscle raises the strength ratings (football: strength,
  both blocks, block shedding, break tackle; basketball: rebounds, interior defense, strength),
  as far as his ceiling allows. Ratings never fall.
- A player who changes position keeps his ratings; his overall becomes the new position's blend
  of them.
- Speed and acceleration come by position: running backs, receivers and corners are the
  fastest, then safeties and linebackers, then tight ends, quarterbacks and defensive linemen,
  with offensive linemen the slowest. A better player is faster, but only about half as much as
  his overall is better. Quarterbacks spread widest, from pocket passers slower than a tackle to
  runners faster than most backs. Speed is mostly there when a player arrives: a year adds none
  to two points (a third with a training focus on it), so a freshman is close to the speed he
  leaves with. In the live game a speed rating sets a man's top speed on one scale, up to 22.8
  mph at the top; the average starter runs about 16 mph at tackle or guard, 18 to 19 at end,
  quarterback and tight end, 20 at linebacker and safety, and 20.5 at back, receiver and corner.
  Tested by `speed comes by position: backs, receivers and corners fastest, linemen slowest,
  quarterbacks the widest spread` and `speed is mostly there at eighteen: a class apart is a
  point or so of it, and a year of growth adds none to three` in `tests/player-ratings.test.cjs`.
- Football reads every rating a position's overall counts somewhere in a game: short, medium
  and deep accuracy by the throw's depth, the quarterback's reading of the defense, routes and
  speed against man or zone coverage, catching, and catching in traffic and jumping on a tight
  window, vision, elusiveness and power for runners and for receivers after the catch, run and pass blocking (backs and tight ends
  kept in to protect included) against run stopping and pass rush, pursuit and tackling, ball
  security against tackling, kick power and accuracy. Kickers and punters count only those two;
  an accurate punter with the end zone in range drops the ball short to pin the returner deep.
  Tested by `the football game reads every rating each position’s overall counts` in `tests/player-ratings.test.cjs`.
- Basketball: every event is decided by the players in it, never by a team average. A shot is
  the shooter's rating for that shot (three, mid-range, finishing or dunking) against the man
  guarding him (contesting a jumper, protecting the rim), with the help defender sharing a shot
  at the rim; a turnover is the ball handler's handling against his defender's hands, and the
  steal is his; a trip to the line is the driver's strength against the defender's discipline;
  a rebound is the two players going for it; an assist reads the passer; a free throw reads the
  shooter alone. A team's scoring, turnovers and rebounding are what its players' matchups add
  up to, so one player's ratings never change a teammate's chances. Shooters take threes, rim
  shots or jumpers by their own ratings (a better shooter takes more threes, a better finisher
  gets to the rim more, so getting better at a shot never steers him toward worse ones), and a
  rim try is a dunk more often for a strong dunker. Who has the ball when a possession breaks
  down follows each position's job: guards most, centers least.
  Tested by `basketball: each shot is the shooter against his defender, never his teammates` and `ratings drive the stats: the rated player makes the play` in `tests/player-ratings.test.cjs`.
- Basketball's league rates are the real Division I season's: an average player against an
  average defender makes the real percentages. The season's norms are the league's average
  shooter, handler and rebounder in each event (weighted by how often each acts) and its average
  defender against each kind of play (weighted by whom he guards), refreshed each preseason.
  Team strength for schedules and the preseason prior is a team's expected margin against the
  league's average team from the same matchups. There is no lift for the top teams: the gap
  between the best and the rest is what their players produce.
  Tested by `a season lands on its measured numbers` in `tests/hoops.test.cjs`.
- In a school dynasty, Team's Rotation sets the starting five and each eligible player's
  share of the 200 regulation minutes. Each player can receive up to 40. Simulated games use
  the shares for playing time and possessions. Live staff substitutions work toward them at
  legal stoppages. Foul-outs can change the rotation and overtime adds minutes.
- When the staff assigns basketball minutes, they start from the rotation spot; stamina stretches or shrinks them, but a
  player never plays more than the one ahead of him in the rotation, so stamina never puts a
  lower-rated player ahead of a better one.
  Tested by `stamina moves minutes but never past a better player` in `tests/player-ratings.test.cjs`.
- A player's card shows the ratings his position counts, most important first, as letter grades,
  in both sports. The editor edits the same ones; the overall it shows is their blend.

## Online games

- A game between two people (two league members' schools, in either sport, or a Quick Game
  against a friend or a rated opponent) is played live online, each person on their own device.
  A game against the computer is played live on one device, the staff playing the other school.
- Both people say they're ready before the toss or the tip; each has 90 seconds, then their staff
  readies them.
- Football: each person has 30 seconds to call the toss (the overtime toss too), 20 to pick
  after winning it (or for overtime's offense or defense, defense past it), 30 for
  each call (60 for the first call after halftime) and 15 for a flag's choice; past it their
  staff decides. Both call at once and neither sees the other's call. A timeout called instead
  of a play stops the clock; when both call one, the home school's counts. A defense whose call
  doesn't fit what the offense lined up in (a defense against a punt, a return team against a
  play) lines up its staff's call for what came out.
- Basketball: a timeout or a media break gives 30 seconds, the half 60, overtime 45 and a
  person's subs 20.
- There is no pause online, only timeouts.
- A person whose device goes quiet for 3 seconds is away and the game waits for them. Away a
  minute at once or two minutes in all, or leaving the game, and their staff plays their school
  for the rest of the game. Nobody loses by forfeit.
- A league game the two members never both play is played from both programs' plans when the
  week runs. Once both are in, the league's turn waits for the game, 25 minutes at most.
  Checked by: `online: a person away too long gets their staff, and finds the game gone on without them`
  and `a game between two league members is played online between them and counts once`.

