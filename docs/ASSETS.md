# Included game assets

The release includes the complete game asset libraries from main, unchanged:

- `public/assets/players/basketball/`: models, animation banks, finish variations, textures,
  appearance resources and catalogs.
- `public/assets/players/football/`: models, animation banks, staff resources, textures,
  appearance resources and catalogs.
- Shared portraits, motion labels, sequences and player catalogs under `public/assets/players/`.
- The original crowd atlas under `public/assets/crowd/`.
- Recorded commentary and source audio archives under `public/audio/` and `audio-library/`.
- Library inventories and mapping reports under `docs/animation-inventory/`,
  `docs/gameplay-motion-library/`, and `docs/action-coverage/`.

The original live renderers, player-editor previews, asset paths, and appearance checks from
main are preserved. No simplified-player substitution or separate asset-pack installation is
introduced by release preparation.

`release:export` includes these assets. It removes credentials, personal deployment settings,
local user state, private captures and git history, not the game asset libraries. Its file manifest
records a SHA-256 for every exported file. The original asset README, catalogs and notices
remain alongside the assets. Asset authorship and notices are unchanged by the code license.
