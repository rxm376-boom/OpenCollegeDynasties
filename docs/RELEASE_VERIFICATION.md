# Release verification

Prepared from current main commit `d97e0cb16ecf4b31a1285c3d9cc94d7b3b4b034d` on 2026-12-05.
The public release has a fresh root commit, a generic contributor identity, and no private repository history. The private repository and its credentials are unchanged.

## Preserved behavior and media

- Synced the current football and basketball season simulators, shared skill utilities, related tests, and game-rule documentation.
- Compared main with the previous production baseline: no files were deleted; the existing UI, live animation code, player editors, ratings generation, depth charts, scheduling, online play, and management features are retained.
- Football V2 remains absent from Quick Play.
- All 12,447 shipped media and library-report files (853,761,631 bytes), including the 2,824 core player/crowd/audio/library files, match current main's Git blob hashes. See [ASSET_PRESERVATION.json](ASSET_PRESERVATION.json).
- Original models, animation mappings, renderers, portraits, textures, and audio are retained.

## Public configuration and privacy

- Deployment and voice credentials remain operator-supplied configuration.
- Private hosting metadata, personal attribution, internal conversations, account databases, and private captures are excluded.
- Required upstream license attribution is retained. No credentials were revoked or changed in the private repository.

## Validation

- TypeScript: passed.
- Production build with the complete asset libraries: passed.
- Seven release-tooling checks: passed.
- Release disclosure scan and independent original-credential/personal-identifier check: passed.

No season simulations or full-game balance simulations were run for this release sync. This sync does not deploy the application.
