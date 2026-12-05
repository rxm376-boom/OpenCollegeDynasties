# Design decisions

Record future technical decisions here without private conversations or personal account information. Current behavior is documented in [GAME_RULES.md](GAME_RULES.md).

## Season simulation

The season simulators remain statistical models separate from the live engines. Football compares player skills with the average FBS starter at the same position and follows the game-clock rules. Basketball derives matchup effects from the distribution of player skills and adjusts shooting for leads beyond the expected matchup margin. Player ratings, depth charts, and assigned rotations remain inputs to these models.
