# Self-hosting

The supported server runtime is Cloudflare Workers with D1, R2 and Durable Objects. Every
installation owns its resources and credentials. Local play needs no Cloudflare login.
This source release is intended for a **fresh installation**, not an in-place migration of an
existing hosted game's Durable Object classes or account data.

## Create resources

```sh
pnpm install --frozen-lockfile
pnpm exec wrangler login
pnpm exec wrangler d1 create college-dynasties
pnpm exec wrangler r2 bucket create college-dynasties-saves
cp .env.example .env.local
```

Fill in `.env.local` with the names you chose and the UUID printed by `d1 create`:

| Variable | Purpose |
| --- | --- |
| `CFB_WORKER_NAME` | Your Worker name |
| `CFB_D1_DATABASE_NAME` | Your D1 database name |
| `CFB_D1_DATABASE_ID` | Your D1 UUID; the local placeholder cannot be deployed |
| `CFB_SAVES_BUCKET` | Your R2 bucket for account saves and online worlds |
| `CFB_DOMAIN` | Optional hostname, without scheme/path; unset uses your workers.dev address |
| `CFB_EVENTS_DATASET` | Optional Analytics Engine dataset; unset disables analytics storage |
| `CFB_VOICE_BUCKET` | Optional R2 bucket for your generated broadcast voice files |
| `CFB_EXTERNAL_GAME_URL`, `CFB_EXTERNAL_GAME_LABEL` | Optional HTTPS link in the main menu; unset hides it |

Vite loads `.env.local` and `.env.production.local`; values exported in the shell take precedence.
Only the optional menu link is defined for the browser. Credentials
stay in the deployment process. Do not put secrets in `VITE_*` variables.

```sh
pnpm deploy
```

The command validates settings, builds, applies D1 migrations to **your** remote database, then
deploys your Worker. It passes command arguments directly without a shell. Authenticate with
`wrangler login`, or set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in your CI secret store.
Choose token scopes for the resources you deploy; never commit token values.

The build writes `dist/server/wrangler.json` with DB/SAVES, the four Durable Objects and any
optional resources. The generated configuration is not a source file and is excluded from release
exports. A custom domain needs to belong to your Cloudflare account. Enabling both bare/www
routes gives the application one canonical host.

## Optional runtime secrets

For league push reminders, generate your own Web Push key pair, then run each command and
paste the value when Wrangler prompts:

```sh
pnpm exec wrangler secret put VAPID_PUBLIC_KEY --config dist/server/wrangler.json
pnpm exec wrangler secret put VAPID_PRIVATE_KEY --config dist/server/wrangler.json
pnpm exec wrangler secret put VAPID_SUBJECT --config dist/server/wrangler.json
```

Use your contact as `VAPID_SUBJECT` (for example `mailto:operator@example.com`). Missing push
settings disable reminders. Never trust platform identity headers on an ordinary public host;
leave `TRUST_SITES_IDENTITY` unset. Sign-in uses the game's own username/password accounts.

## Optional voice generation

`node scripts/build-show-voice.mjs --estimate` estimates output without credentials or paid calls.
Actual generation requires your `DEEPINFRA_API_KEY`, `VOICE_PBP`, and `VOICE_COLOR` values.
Use voices you have permission to use. The offline tool makes explicit external API calls only
when you invoke it. Set `CFB_VOICE_BUCKET` before using its `--upload` option. Without a voice
bucket the broadcast can use captions; the already bundled commentary is separate.

## Local built-server accounts

```sh
pnpm build
pnpm exec wrangler d1 migrations apply DB --local --config dist/server/wrangler.json
pnpm start
```

Migrations and the built server both use `.wrangler/state`. This contains local user data and
must not be committed or published. Browser device saves stay on that device. No production
DB, saves, account exports, or deployment credentials are included in this source release.
