// Builds and deploys to the operator's Cloudflare account. No shared account or token is bundled.
import { spawnSync } from 'node:child_process';
import { loadEnv } from 'vite';
import { deploymentConfig } from './deployment-config.mjs';

const env = { ...loadEnv('production', process.cwd(), ''), ...process.env };
const config = deploymentConfig(env, { deploy: true });
function run(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run('node_modules/vinext/dist/cli.js', ['build']);
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
const builtConfig = ['--config', 'dist/server/wrangler.json'];
run(wrangler, ['d1', 'migrations', 'apply', config.databaseName, '--remote', ...builtConfig]);
run(wrangler, ['deploy', ...builtConfig]);
