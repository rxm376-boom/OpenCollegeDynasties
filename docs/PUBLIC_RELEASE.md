# Public source release

This preparation starts from main, not experimental/native work. The recovered Football V2
external launcher is removed. The preparation checkout may still have private git history;
**publish only the output of `pnpm release:export NEW_PATH`**, never this checkout's history.

The exporter uses an explicit source-root allowlist, rejects symlinks, scans the copy, writes a
SHA-256 manifest, and never copies `.git`, remotes, author history, environment settings,
account/state databases, private captures, node_modules or compiled output. Both sports’ full
models, animations, textures, portraits, library metadata, and audio archives are included.
No remote is created or modified.

Run `pnpm release:audit` after changing source. It reports only rule names and file locations,
never matched credential values. It checks common key formats, private keys, hardcoded
credential assignments, personal email providers (except mandatory font attribution), private
hosting project IDs, experimental engine paths and executable game installers. This is a source scan,
not proof that arbitrary future text cannot contain identifying information; review additions.

Before any public publication, rotate previously committed deployment and offline voice-service
credentials in their provider dashboards. A fresh history removes copies from the new repo,
not from existing private histories or provider systems. Use new credentials only in local
settings or the target host's secret store. No credential rotation or production deployment is
performed by these preparation scripts.

After reviewing the export, a future initial commit can be created there with your chosen git
author identity. That is a separate publication step; this preparation does not set an author,
create a GitHub repository, or make any content public.
