/** Build-time settings only. Secrets are never injected into browser code. */
const optional = (env, key) => env[key]?.trim() || undefined;
const resource = (value, key) => {
  if (value && !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(value))
    throw new Error(`${key} must be a resource name, not a URL or command.`);
  return value;
};
export function deploymentConfig(env = process.env, { deploy = false } = {}) {
  const get = (key) => optional(env, key);
  if (deploy) {
    for (const key of ['CFB_WORKER_NAME', 'CFB_D1_DATABASE_NAME', 'CFB_D1_DATABASE_ID', 'CFB_SAVES_BUCKET'])
      if (!get(key)) throw new Error(`Set ${key} before deploying (see .env.example).`);
  }
  const databaseId = get('CFB_D1_DATABASE_ID') || '00000000-0000-4000-8000-000000000000';
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(databaseId) ||
      (deploy && databaseId === '00000000-0000-4000-8000-000000000000'))
    throw new Error('CFB_D1_DATABASE_ID must be your D1 database UUID.');
  const domain = get('CFB_DOMAIN');
  if (domain && !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain))
    throw new Error('CFB_DOMAIN must be a hostname without a scheme or path.');
  const externalUrl = get('CFB_EXTERNAL_GAME_URL');
  let externalGame = null;
  if (externalUrl) {
    const url = new URL(externalUrl);
    if (url.protocol !== 'https:' || url.username || url.password)
      throw new Error('CFB_EXTERNAL_GAME_URL must be an HTTPS URL without credentials.');
    externalGame = { url: url.href, label: get('CFB_EXTERNAL_GAME_LABEL') || 'Play Another Game' };
  }
  return {
    name: resource(get('CFB_WORKER_NAME'), 'CFB_WORKER_NAME') || 'college-dynasties',
    databaseName: resource(get('CFB_D1_DATABASE_NAME'), 'CFB_D1_DATABASE_NAME') || 'college-dynasties',
    databaseId,
    savesBucket: resource(get('CFB_SAVES_BUCKET'), 'CFB_SAVES_BUCKET') || 'college-dynasties-saves',
    voiceBucket: resource(get('CFB_VOICE_BUCKET'), 'CFB_VOICE_BUCKET'),
    eventsDataset: resource(get('CFB_EVENTS_DATASET'), 'CFB_EVENTS_DATASET'),
    domain,
    externalGame,
  };
}
