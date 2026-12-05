// An in-memory stand-in for the R2 bucket binding (SAVES) with the calls the APIs use.
module.exports = function fakeBucket() {
  const objects = new Map();
  const object = (bytes) => ({
    body: new Blob([bytes]).stream(),
    text: async () => new TextDecoder().decode(bytes),
    json: async () => JSON.parse(new TextDecoder().decode(bytes)),
    arrayBuffer: async () => bytes.slice().buffer,
  });
  return {
    objects,
    async put(key, value) {
      const bytes =
        typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value).slice();
      objects.set(key, bytes);
    },
    async get(key) {
      return objects.has(key) ? object(objects.get(key)) : null;
    },
    async delete(keys) {
      for (const k of [keys].flat()) objects.delete(k);
    },
    async list({ prefix = '' } = {}) {
      return {
        objects: [...objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
        truncated: false,
      };
    },
    count: (prefix = '') => [...objects.keys()].filter((k) => k.startsWith(prefix)).length,
  };
};
