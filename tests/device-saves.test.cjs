// Device saves (lib/dynasty/store.ts saveLocal) on every click: the save copies the world the
// moment it is called, never reads the saved world back, skips re-checking the simulation's own
// worlds, and still refuses to overwrite a newer save from another tab.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const out = require('./dynasty-build.cjs')();

// A small IndexedDB: values are copied when a request is made, requests in a transaction run in
// order, writes land when the transaction commits and vanish when it aborts, and transactions
// run one after another in the order they were created.
const reads = { worlds: 0 };
const databases = new Map();
let queue = Promise.resolve();
function fakeIndexedDB() {
  const request = () => ({ onsuccess: null, onerror: null, result: undefined, error: null });
  function transaction(data) {
    const steps = [],
      writes = [];
    let aborted = false;
    const t = {
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      abort() {
        aborted = true;
      },
      objectStore(name) {
        const view = () => {
          const m = new Map(data.get(name));
          for (const w of writes) if (w.store === name) w.apply(m);
          return m;
        };
        const read = (fn) => {
          const r = request();
          steps.push(() => {
            r.result = fn(view());
            r.onsuccess?.();
          });
          return r;
        };
        const write = (apply) => {
          const r = request();
          steps.push(() => {
            writes.push({ store: name, apply });
            r.onsuccess?.();
          });
          return r;
        };
        return {
          get(id) {
            if (name === 'worlds') reads.worlds++;
            return read((m) => structuredClone(m.get(id)));
          },
          getAll() {
            if (name === 'worlds') reads.worlds++;
            return read((m) => [...m.values()].map((v) => structuredClone(v)));
          },
          put(value) {
            const copy = structuredClone(value);
            return write((m) => m.set(copy.id, copy));
          },
          delete(id) {
            return write((m) => m.delete(id));
          },
        };
      },
    };
    queue = queue.then(
      () =>
        new Promise((done) =>
          setTimeout(() => {
            for (let i = 0; i < steps.length && !aborted; i++) steps[i]();
            if (aborted) t.onabort?.();
            else {
              for (const w of writes) w.apply(data.get(w.store));
              t.oncomplete?.();
            }
            done();
          }),
        ),
    );
    return t;
  }
  return {
    open(name) {
      const r = request();
      setTimeout(() => {
        let data = databases.get(name);
        const fresh = !data;
        if (fresh) databases.set(name, (data = new Map()));
        const db = {
          objectStoreNames: { contains: (n) => data.has(n) },
          createObjectStore: (n) => data.set(n, new Map()),
          transaction: (n) => transaction(data, n),
          close() {},
        };
        r.result = db;
        if (fresh) r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
}
globalThis.indexedDB = fakeIndexedDB();
const Store = require('../' + out + '/store.js');

// Not a full world: a trusted save must not re-check it, so this passes only when it isn't.
const world = (id, revision) => ({
  id,
  name: 'Test',
  user: 'Coral Gables',
  year: 2026,
  revision,
  conferences: [],
  schools: [{ name: 'Coral Gables', note: 'before' }],
});
const stored = async (id) => {
  const db = await new Promise((resolve) => {
    const r = indexedDB.open('cfb-dynasty-v2', 1);
    r.onsuccess = () => resolve(r.result);
  });
  return new Promise((resolve) => {
    const t = db.transaction(['worlds'], 'readonly'),
      r = t.objectStore('worlds').get(id);
    reads.worlds--; // the test's own read
    r.onsuccess = () => resolve(r.result?.world);
  });
};

test('a click saves the world as it was when the save was called', async () => {
  await Store.saveReady();
  const w = world('d-click', 1),
    saved = Store.saveLocal(w, 0, true, false, true);
  // the simulation moves on and changes its world in place before the write finishes
  w.revision = 2;
  w.schools[0].note = 'after';
  await saved;
  const kept = await stored('d-click');
  assert.equal(kept.revision, 1);
  assert.equal(kept.schools[0].note, 'before');
});

test('saving never reads the saved world back', async () => {
  const before = reads.worlds;
  for (let r = 1; r <= 5; r++) await Store.saveLocal(world('d-reads', r), 0, true, false, true);
  assert.equal(reads.worlds, before);
  assert.equal((await stored('d-reads')).revision, 5);
});

test('a newer save from another tab is never overwritten', async () => {
  await Store.saveLocal(world('d-tabs', 7), 0, true, false, true);
  await assert.rejects(
    Store.saveLocal(world('d-tabs', 6), 0, true, false, true),
    /changed in another tab/,
  );
  assert.equal((await stored('d-tabs')).revision, 7);
  const summary = (await Store.localSaves()).find((s) => s.id === 'd-tabs');
  assert.equal(summary.revision, 7);
  // an account restore may replace it on purpose
  await Store.saveLocal(world('d-tabs', 3), 0, false, true, true);
  assert.equal((await stored('d-tabs')).revision, 3);
});

test('worlds from outside the simulation are still checked', async () => {
  await assert.rejects(Store.saveLocal(world('d-outside', 1)), /Invalid dynasty save/);
});
