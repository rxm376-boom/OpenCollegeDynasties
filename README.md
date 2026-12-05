# College Dynasties

A browser college sports management game with football, basketball, athletic director and
commissioner careers, local saves, online leagues, and live Quick Play.

This source release is based on the production `main` branch. Experimental recovered engines
and the Football V2 entry are excluded. Project-authored source is available under [MIT](LICENSE).
See [third-party notices](THIRD_PARTY_NOTICES.md) for separately licensed dependencies and media.

## Run locally

Use Node.js **22.13 or newer** and **pnpm 11.25.0** (the version in `package.json`).

```sh
corepack enable
corepack prepare pnpm@11.25.0 --activate
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:5173`. No account, API key, cloud login, or paid service is needed for
local careers or Quick Play. Vite emulates the Cloudflare bindings locally; device saves use
IndexedDB. Apply D1 migrations to use local accounts/online APIs:

```sh
pnpm build
pnpm exec wrangler d1 migrations apply DB --local --config dist/server/wrangler.json
pnpm start
```

`pnpm start` runs the built app and uses `.wrangler/state`. Local development uses Vite's own
emulator state; use the built app for the account workflow above. Open the address Wrangler
prints. Web Push and remote voice synthesis remain optional.

## Player assets

Both sports' complete models, animations, textures, portraits, catalogs, and library metadata
from `main` are included. The original renderers and live player-editor previews are retained.
The crowd asset and recorded audio libraries are included as well. No separate player pack is
required. See [ASSETS.md](docs/ASSETS.md) for the existing library layout.

## Host your own copy

[DEPLOYMENT.md](docs/DEPLOYMENT.md) explains how to use **your own** Cloudflare Worker, D1
and R2 resources. Copy `.env.example` to `.env.local` for build settings and optionally
`.dev.vars.example` to `.dev.vars` for local runtime secrets. Neither populated file belongs in git.
All settings default to local resources, no analytics dataset, no external game link, and no
remote voice bucket. The supported backend is Cloudflare; another provider needs adapters for
D1, R2, and Durable Objects rather than just a replacement URL.

## Development

```sh
pnpm typecheck
pnpm test tests/auth-api.test.cjs tests/quick-play.test.cjs
pnpm release:audit
pnpm build
```

Do not use broad season simulation runs as a release prerequisite. See [TESTING.md](docs/TESTING.md)
for the separate simulation checks, and [CONTRIBUTING.md](CONTRIBUTING.md) before making changes.
Screens are in `components/dynasty/`, rules in `lib/dynasty/`, APIs in `lib/*-api.mjs`, and
Cloudflare entry points in `worker/`. Read [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) for interface work.

## Prepare a new repository later

```sh
pnpm release:export /path/to/new/college-dynasties
```

This writes an audited copy with a SHA-256 file manifest and **no `.git` directory or history**.
It includes the game assets and excludes local secrets, state, private captures and build output. Review the
export, initialize git in that output, and create the new repository when ready. Nothing in the
export command creates a remote or publishes content. See [PUBLIC_RELEASE.md](docs/PUBLIC_RELEASE.md).
