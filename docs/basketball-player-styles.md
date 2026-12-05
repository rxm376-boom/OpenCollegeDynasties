# Basketball player animation styles

The player editor in My Universes and Dynasty uses these styles for basketball roster players.
The Dynasty recruit editor exposes the same choices. Use the play button beside a choice to
preview the motion on the player model. Previews use the live animation bank and load it on demand.

## Player editor choices

| Style | Choices and source clips |
| --- | --- |
| Standing dribble | Low (`dO7B3`), Upright (`nIPFn`) |
| Moving dribble | Long Push (`oFlRk`), Quick Push (`3snpbe`), Close Carry (`3Rx4nS`) |
| Crossover | Sweep (`20sjuA`), Quick (`1g6gsv`) |
| Between the legs | Stride (`3PJfxC`), Drop (`4Lh2dk`) |
| Jump shot | Standard (`2Emyxi`), Early Extension (`2XBh0q`), Forward Release (`4FJQ0u`). The release applies to jumpers, threes, and pull-ups. |
| Free-throw routine | Settle (`2dRvcL`), Ball Lift (`29LdLh`), Overhead Stretch (`2dBDjL`), Rock Back (`2dbs8q`) |
| Bounce pass | Standard (`4TgmVt` → `2t69JQ`), Extended (`4TgmYJ` → `2t6AWQ`) |
| Defensive stance | Ready (`3mZiqI`), Wide (`2csIrV`) |
| Contest and block | Compact Landing (`3p8oyP`), Wide Landing (`1dTtAt`). Both share the jump and reach. |
| Rebound | Gather (`2B1pf0`), High Reach (`27QKc0` → `1Zt21K`) |
| Idle stance | Square (`18uDHw`), Relaxed (`1p0MZd`), Weight Shift (`1HXn4m`) |
| Free-throw lane stance | Relaxed (`1p0MZd`), Weight Shift (`1HXn4m`) |
| Disappointment | Subtle (`1HXn4m`), Expressive (`1BA9gh`) |

## Assignment and live play

Each category draws independently from the player's ID. The generated profile goes on opening
rosters, Quick Play rosters, walk-ons, and incoming recruits. Signing copies the recruit's
profile to the roster. Transfers retain the same player record. Edits save with the roster or
recruit, or as an opening-roster override in a universe file. Live play and replays read the
style from each athlete on the floor, including after a substitution.

A style selects how a move looks. The engine still decides which move to use, where the player
moves, when the ball releases, and how an action is scored. The free-throw style covers the
routine before the delivery. Protected dribbles, spin moves, hesitation, behind-the-back
moves, layups, and dunks use their action-specific animations. A player's recovery from a dive
still follows the dive and possession outcome.

The asset inventory (generated report; excluded from public source) lists the raw footage. A dribble
sound cue is also present on cuts, gathers, and other scenes. The
engine map (generated report; excluded from public source) records live bindings for all
player and official moves, including those with a single take.
