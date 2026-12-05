# Contributing

Use the pinned pnpm version and Node.js 22.13+. Read AGENTS.md, DESIGN_SYSTEM.md and the
relevant docs/design files. Keep UI changes focused and check the affected screens.

Run `pnpm typecheck` and tests for the code you change. The default public CI checks source
safety, deployment configuration, accounts, Quick Play and a production build. Season
simulations and full-game balance checks are separate, explicit work; they are not run by
release preparation. Model, animation, appearance, and library checks use the included assets.

Run `pnpm release:audit` before sharing code and `pnpm release:export NEW_PATH` when preparing
a history-free distribution. Preserve the game’s models, animations and other assets.
Do not commit private settings, account data, or private captures. Report security issues privately using GitHub's private vulnerability
reporting when the new repository enables it; never paste live credentials into issues.
