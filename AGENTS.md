# Contributing instructions

Read DESIGN_SYSTEM.md and the relevant docs/design file before changing screens or styles.
Keep football and basketball behavior aligned where the rules are shared.
Run type checking and checks relevant to the change. Season simulations are separate, opt-in work;
do not run them as part of release preparation.
Preserve all models, animations, textures, portraits and audio from main. Do not remove or
replace game assets or features without explicit user authorization.
Never commit populated environment files, user databases, credentials or private captures. See docs/ASSETS.md, docs/DEPLOYMENT.md and scripts/release-audit.mjs.
This is a source release prepared from main; experimental engines and Football V2 are excluded.
