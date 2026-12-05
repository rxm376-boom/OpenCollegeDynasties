# Security

Keep API tokens, Web Push private keys, populated .env/.dev.vars files and local DB/save
state out of git. Configure deployment credentials in your own environment or CI secret store.
`pnpm release:audit` and `release:export` help catch accidental source disclosures; they do
not revoke exposed credentials. Rotate an exposed key with its provider immediately.

For a future public repository, use GitHub private vulnerability reporting when enabled. If it
is unavailable, ask maintainers for a private reporting channel without including exploit details
or secrets in the public issue. No personal contact address is embedded in this repository.
