# Testing

Use Node.js 22.13+ and the package's pinned pnpm version.

```sh
pnpm typecheck
pnpm test:release
pnpm release:audit
pnpm test tests/auth-api.test.cjs tests/quick-play.test.cjs
pnpm build
```

Public CI runs these release checks. They do not play seasons. Release preparation must not
start season simulations or the full balance suite.

## Changes to rules or UI

`pnpm test tests/area.test.cjs` compiles `lib/dynasty` once and runs only the named CommonJS
test files, in parallel. Engine build folders and test logs are cached in `.sites-runtime/`.
Use the runner for engine tests; `pnpm test:release` is the separate Node ESM tooling suite.
Choose checks that exercise your change. UI work follows DESIGN_SYSTEM.md and its area docs.

The historical `pnpm test` / `pnpm check` default quick set contains broader simulation work;
it is not the public source-release gate. `pnpm test --slow` and `--all` are explicit opt-in
simulation/full-game work, not post-merge or release-preparation steps. The underlying season
simulation needs separate work and is not certified by the release checks.

## Player media

Both sports' model, animation, texture, portrait and audio libraries are included. Existing
geometry, clip, editor and appearance checks retain their original behavior from main; no
asset checks are skipped merely to accommodate an asset-free distribution.

The release tooling tests also verify that export preserves models, animation GLBs, compressed
finish banks, portraits and audio archives byte for byte while omitting credentials and git
history. Asset-library reports under docs/animation-inventory, docs/gameplay-motion-library
and docs/action-coverage are included.
