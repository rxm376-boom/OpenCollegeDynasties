import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deploymentConfig } from '../scripts/deployment-config.mjs';
import { auditRelease } from '../scripts/release-audit.mjs';
import { exportRelease } from '../scripts/export-public-release.mjs';

function fixture(run) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cfb-release-'));
  try {
    return run(folder);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
function put(root, file, text) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

test('new operators get local bindings with no analytics or outside promotion', () => {
  const local = deploymentConfig({});
  assert.equal(local.name, 'college-dynasties');
  assert.equal(local.eventsDataset, undefined);
  assert.equal(local.voiceBucket, undefined);
  assert.equal(local.externalGame, null);
  assert.throws(() => deploymentConfig({}, { deploy: true }), /CFB_WORKER_NAME/);
});

test('deployment uses only supplied resources and rejects invalid or injected configuration', () => {
  const env = {
    CFB_WORKER_NAME: 'my-game',
    CFB_D1_DATABASE_NAME: 'my-db',
    CFB_D1_DATABASE_ID: '11111111-2222-4333-8444-555555555555',
    CFB_SAVES_BUCKET: 'my-saves',
    CFB_DOMAIN: 'game.example.com',
    CFB_EXTERNAL_GAME_URL: 'https://example.com/play',
    CFB_EXTERNAL_GAME_LABEL: 'Play',
  };
  const config = deploymentConfig(env, { deploy: true });
  assert.equal(config.name, 'my-game');
  assert.equal(config.savesBucket, 'my-saves');
  assert.deepEqual(config.externalGame, { url: 'https://example.com/play', label: 'Play' });
  assert.throws(
    () => deploymentConfig({ ...env, CFB_D1_DATABASE_NAME: 'db; echo bad' }),
    /resource name/,
  );
  assert.throws(
    () => deploymentConfig({ ...env, CFB_DOMAIN: 'https://example.com/path' }),
    /hostname/,
  );
  assert.throws(
    () => deploymentConfig({ ...env, CFB_EXTERNAL_GAME_URL: 'javascript:alert(1)' }),
    /HTTPS/,
  );
  assert.throws(
    () => deploymentConfig({ ...env, CFB_EXTERNAL_GAME_URL: 'https://user:password@example.com/' }),
    /credentials/,
  );
});

test('history-free export excludes settings, account data and private git metadata', () =>
  fixture((base) => {
    const root = path.join(base, 'source');
    fs.mkdirSync(root);
    put(root, 'README.md', '# A source project\n');
    put(root, '.env.example', 'CFB_WORKER_NAME=\n');
    for (const file of [
      '.git/config',
      '.env.local',
      '.dev.vars',
      '.openai/hosting.json',
      '.wrangler/state/db.sqlite',
      'docs/screenshots/private.png',
      'scripts/private.key',
      'node_modules/payload.js',
      'dist/server/compiled.js',
    ])
      put(root, file, 'private fixture data');
    const target = path.join(base, 'export');
    assert.equal(exportRelease(root, target).findings.length, 0);
    assert.equal(fs.readFileSync(path.join(target, 'README.md'), 'utf8'), '# A source project\n');
    assert.ok(fs.existsSync(path.join(target, '.env.example')));
    assert.ok(fs.existsSync(path.join(target, 'RELEASE_MANIFEST.json')));
    for (const file of [
      '.git',
      '.env.local',
      '.dev.vars',
      '.wrangler',
      '.openai',
      'docs/screenshots',
      'scripts/private.key',
      'node_modules',
      'dist',
    ])
      assert.equal(fs.existsSync(path.join(target, file)), false, file);
    assert.throws(() => exportRelease(root, target), /already exists/);
    assert.throws(() => exportRelease(root, root), /source|parent/);
  }));

test('a credential in ordinary source blocks export without revealing its value', () =>
  fixture((base) => {
    const root = path.join(base, 'source');
    fs.mkdirSync(root);
    const credential = ['cfut', 'synthetic_not_a_real_credential_123456789'].join('_');
    put(root, 'scripts/example.mjs', `const token = '${credential}';`);
    const result = auditRelease(root);
    assert.equal(result.findings[0].rule, 'cloud-token');
    assert.equal(JSON.stringify(result).includes(credential), false);
    const target = path.join(base, 'export');
    assert.throws(() => exportRelease(root, target), /audit failed/);
    assert.equal(fs.existsSync(target), false);
    fs.rmSync(path.join(root, 'scripts/example.mjs'));
    put(root, '.dev.vars.example', 'VAPID_PRIVATE_KEY=synthetic_fixture_value\n');
    assert.equal(auditRelease(root).findings[0].rule, 'populated-secret-template');
    assert.throws(() => exportRelease(root, target), /audit failed/);
  }));

test('an allowed source path cannot smuggle a symlink into the export', () =>
  fixture((base) => {
    const root = path.join(base, 'source');
    fs.mkdirSync(root);
    put(root, 'scripts/real.mjs', 'export default 1;');
    fs.symlinkSync(path.join(base, 'outside'), path.join(root, 'scripts/link.mjs'));
    assert.throws(() => exportRelease(root, path.join(base, 'export')), /symlink/);
  }));

test('release UI excludes the recovered external football launcher', () => {
  const source = fs.readFileSync(new URL('../components/dynasty/app.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /title="Football V2"|href="https?:\/\/[^\"]*football-v2/);
});

test('export retains complete player models, animations, portraits and audio archives unchanged', () =>
  fixture((base) => {
    const root = path.join(base, 'source');
    fs.mkdirSync(root);
    const assets = [
      'public/assets/players/basketball/models/player-high.glb',
      'public/assets/players/basketball/animations/live-player.glb',
      'public/assets/players/basketball/animations/finishes/part-001.glb.gz',
      'public/assets/players/football/models/body-variant-high.glb',
      'public/assets/players/football/animations/live-player.glb',
      'public/assets/players/portraits/football/12.webp',
      'audio-library/basketball/basketball-nova.zip',
      'docs/animation-inventory/basketball.json',
    ];
    for (const asset of assets) put(root, asset, 'unchanged asset bytes: ' + asset);
    const target = path.join(base, 'export');
    assert.equal(exportRelease(root, target).findings.length, 0);
    for (const asset of assets)
      assert.deepEqual(fs.readFileSync(path.join(target, asset)), fs.readFileSync(path.join(root, asset)), asset);
  }));
