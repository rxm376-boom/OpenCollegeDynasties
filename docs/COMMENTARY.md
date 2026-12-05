# Broadcast commentary

Games have a two-person booth, a play-by-play announcer and a color analyst, who call each play in captions. There is no spoken voice: a pre-recorded voice library was built and then dropped (October 2026) because the delivery sounded flat.

## How a line is chosen

`lib/dynasty/commentary.ts` reads the play log (`PlayEvent`s, the same log the box score keeps) in order and keeps running state: player yards and touchdowns from each play's stat credits, drive length, unanswered points, the largest deficit each team has faced, turnovers. For each play it works out the situation (run or pass, gain bucket, first down, third and fourth down conversions, red zone, touchdowns, turnovers, penalties, kicks, lead changes, ties, comebacks, late and close, blowouts, milestones such as 100 rushing yards) and picks:

- one play-by-play call for the result,
- a score update after kicks and at the end of quarters,
- in live games, the next down and distance when it is third or fourth down,
- sometimes an analyst line, more often on big moments,
- closing lines at the final whistle: result or upset (from the poll), the winner's new record, rivalry or playoff stakes, overtime.

Pregame lines introduce the matchup with rankings, records, rivalry, neutral site or playoff stakes. There are about 110 situations and 300 line variants. A line is not reused while another variant for the same situation is unused, and never within six lines of itself.

Lines are templates with slots, for example `{passer} finds {receiver} for {yds} and a first down.` Slots are filled with schools, player last names, yardages, down and distance, scores, field position, poll ranks and records.

## In the game

`components/dynasty/broadcast-booth.tsx` shows the last few captions in the live game screen and in the broadcast viewer, with a button to hide them (remembered per device). When several plays arrive at once (sim drive), the booth calls the scoring play or turnover among them.

The broadcast viewer passes a cue for each play phase (`presnap`, `snap`, `whistle`, `replay`, `card`). The booth sets up third and fourth downs at `presnap`, calls the result at `whistle` and adds analysis on `replay`. Replays of finished games get player names from `namesFromBox(box)`.
