import vinext from 'vinext';
import { defineConfig, loadEnv } from 'vite';
import { configureToolEnvironment } from './scripts/tool-environment.mjs';
import { deploymentConfig } from './scripts/deployment-config.mjs';
import { showVoicePreview } from './scripts/vite/show-voice-plugin.mjs';

export default defineConfig(async ({ mode }) => {
  // Only the explicit, non-secret defines below reach the client bundle.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const deployment = deploymentConfig(env);
  configureToolEnvironment(process.cwd());
  const { cloudflare } = await import('@cloudflare/vite-plugin');
  return {
    define: {
      __CFB_EXTERNAL_GAME__: JSON.stringify(deployment.externalGame),
    },
    plugins: [
      vinext(),
      showVoicePreview(),
      cloudflare({
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        inspectorPort: false,
        config: {
          name: deployment.name,
          main: './worker/index.ts',
          compatibility_date: '2026-05-15',
          compatibility_flags: ['nodejs_compat'],
          d1_databases: [
            {
              binding: 'DB',
              database_name: deployment.databaseName,
              database_id: deployment.databaseId,
              migrations_dir: '../../drizzle',
            },
          ],
          r2_buckets: [
            { binding: 'SAVES', bucket_name: deployment.savesBucket },
            ...(deployment.voiceBucket
              ? [{ binding: 'VOICE', bucket_name: deployment.voiceBucket }]
              : []),
          ],
          ...(deployment.eventsDataset
            ? {
                analytics_engine_datasets: [
                  { binding: 'EVENTS', dataset: deployment.eventsDataset },
                ],
              }
            : {}),
          ...(deployment.domain
            ? {
                routes: [
                  { pattern: deployment.domain, custom_domain: true },
                  { pattern: 'www.' + deployment.domain, custom_domain: true },
                ],
              }
            : {}),
          durable_objects: {
            bindings: [
              { name: 'LEAGUE_RUNNER', class_name: 'LeagueRunner' },
              { name: 'GAME_ROOM', class_name: 'GameRoom' },
              { name: 'UNIVERSE_SHARE', class_name: 'UniverseShare' },
              { name: 'MATCHMAKER', class_name: 'Matchmaker' },
            ],
          },
          // Fresh installations only. This source release is not an in-place production migration.
          migrations: [
            {
              tag: 'v1',
              new_sqlite_classes: ['LeagueRunner', 'GameRoom', 'UniverseShare', 'Matchmaker'],
            },
          ],
        },
      }),
    ],
  };
});
