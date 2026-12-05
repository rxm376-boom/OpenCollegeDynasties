import { World, Conference, validateWorld, loadWorld } from './engine';
import { compactWorld } from './save-format';
/**
 * A dynasty on this device. The list holds only this summary; the world itself sits in its own
 * store and is read when the dynasty opens, so listing saves never loads 50 MB worlds.
 */
export type Save = {
  id: string;
  name: string;
  user: string;
  year: number;
  updated: number;
  /** The saved world's revision, so a save can check for a newer one without reading the world. */
  revision: number;
  cloudRevision: number;
  dirty: boolean;
  /** A commissioner dynasty's conference (its lead school only), for the saves list. */
  office?: Conference;
  /** Listed from the account only; not on this device yet. */
  cloudOnly?: boolean;
  /** The dynasty this one was copied from. */
  parent?: string;
};
const DB = 'cfb-dynasty-v2';
let ownerScope = '';
let unreadable: { id: string; name: string; error: string }[] = [];
export const recoverySaves = () => unreadable;
/** Notes a dynasty the simulation worker could not read, so Saves & checkpoints can offer it. */
export function markUnreadable(save: { id: string; name: string }, error: string) {
  if (!unreadable.some((u) => u.id === save.id)) unreadable.push({ ...save, error });
}
export function setOwner(id: string | null) {
  ownerScope = id || '';
}
const databaseName = (scopeOverride?: string) =>
  DB + ((scopeOverride ?? ownerScope) ? '-' + (scopeOverride ?? ownerScope) : '');
function database(scopeOverride?: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(databaseName(scopeOverride), 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['saves', 'worlds', 'checkpoints', 'checkpoint-meta'])
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(Error('Unable to open device saves.'));
  });
}
const FULL =
  'Your device is out of storage for saves. Free some space or delete an old dynasty, then try again.';
const quota = (e: DOMException | null) => e?.name === 'QuotaExceededError';
let persistAsked = false;
/**
 * Asks the browser to keep this site's saves through storage cleanup. Without it, Safari clears
 * the saves of a site that goes unvisited for about a week. Asked once per session.
 */
export async function keepSaves() {
  if (persistAsked) return;
  persistAsked = true;
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // Some browsers refuse silently; the saves still work, just without the guarantee.
  }
}
/** Whether the browser has promised to keep this site's saves. */
export async function savesKept() {
  try {
    return !!(await navigator.storage?.persisted?.());
  } catch {
    return false;
  }
}
/** The dynasties on this device, newest first (summaries only). */
export async function localSaves(scopeOverride?: string): Promise<Save[]> {
  const db = await database(scopeOverride);
  return new Promise((resolve, reject) => {
    const t = db.transaction('saves', 'readonly'),
      r = t.objectStore('saves').getAll();
    r.onsuccess = () => resolve((r.result as Save[]).sort((a, b) => b.updated - a.updated));
    r.onerror = () => reject(r.error);
    t.oncomplete = () => db.close();
  });
}
/** Reads one dynasty's world from this device. */
export async function readLocal(id: string, scopeOverride?: string): Promise<World> {
  const db = await database(scopeOverride);
  const stored = await new Promise<{ world: World } | undefined>((resolve, reject) => {
    const t = db.transaction('worlds', 'readonly'),
      r = t.objectStore('worlds').get(id);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    t.oncomplete = () => db.close();
  });
  if (!stored) throw Error('This dynasty is missing from this device.');
  try {
    return loadWorld(stored.world);
  } catch (e) {
    if (!unreadable.some((u) => u.id === id))
      unreadable.push({ id, name: stored.world?.name || id, error: (e as Error).message });
    throw Error('This dynasty could not be read. Delete it under Dynasty, in Your Dynasties.');
  }
}
const summary = (world: World, cloudRevision: number, dirty: boolean): Save => ({
  id: world.id,
  name: world.name,
  user: world.user,
  year: world.year,
  updated: Date.now(),
  revision: world.revision,
  cloudRevision,
  dirty,
  ...(() => {
    const c = world.commissioner
      ? world.conferences.find((c) => c.id === world.commissioner!.conference)
      : undefined;
    return c ? { office: { ...c, teams: c.teams.slice(0, 1) } } : {};
  })(),
  ...(world.lineage?.parent ? { parent: world.lineage.parent } : {}),
});
// Saving stays open on one connection, so a save starts writing the moment it is called: the
// browser copies the world right then, and the simulation can move on to the next click while
// the write finishes.
let saveConnection: { name: string; db: Promise<IDBDatabase>; open?: IDBDatabase } | null = null;
function saveDatabase() {
  const name = databaseName();
  if (saveConnection?.name !== name) {
    saveConnection?.open?.close();
    const entry: NonNullable<typeof saveConnection> = { name, db: database() };
    entry.db.then(
      (db) => {
        entry.open = db;
        // another tab upgrading or deleting the database gets it back
        db.onversionchange = () => {
          db.close();
          if (saveConnection === entry) saveConnection = null;
        };
      },
      () => {
        if (saveConnection === entry) saveConnection = null;
      },
    );
    saveConnection = entry;
  }
  return saveConnection;
}
/** Opens the save connection ahead of the first save. */
export async function saveReady() {
  await saveDatabase().db;
}
/**
 * Saves a world on this device. A world from outside the simulation (a new dynasty, an account
 * copy, a checkpoint) is checked first; the simulation worker's own worlds pass `trusted`, since
 * every action already keeps them valid. A newer save of the same dynasty, from another tab, is
 * never overwritten unless `allowOlder`: its revision is read from the small save record, never
 * from the world.
 */
export async function saveLocal(
  world: World,
  cloudRevision = 0,
  dirty = true,
  allowOlder = false,
  trusted = false,
) {
  if (!trusted) validateWorld(world);
  keepSaves();
  const connection = saveDatabase(),
    db = connection.open ?? (await connection.db);
  return new Promise<void>((resolve, reject) => {
    let t: IDBTransaction;
    try {
      t = db.transaction(['saves', 'worlds'], 'readwrite');
    } catch {
      // the connection closed under us (another tab upgraded the database): reopen once
      if (saveConnection === connection) saveConnection = null;
      saveLocal(world, cloudRevision, dirty, allowOlder, true).then(resolve, reject);
      return;
    }
    const records = t.objectStore('saves'),
      old = records.get(world.id);
    // Written in the same transaction as the check: a stale save aborts and nothing is kept.
    t.objectStore('worlds').put({ id: world.id, world });
    records.put(summary(world, cloudRevision, dirty));
    let stale = false;
    old.onsuccess = () => {
      const before = old.result as Save | undefined;
      if (!allowOlder && before && before.revision > world.revision) {
        stale = true;
        t.abort();
      }
    };
    t.oncomplete = () => resolve();
    t.onerror = () =>
      reject(
        Error(quota(t.error) ? FULL : 'Your device save failed. Keep this tab open and try again.'),
      );
    t.onabort = () => {
      if (stale) reject(Error('This dynasty changed in another tab. Reload before editing.'));
      else if (quota(t.error)) reject(Error(FULL));
      else reject(Error('Your device save failed. Keep this tab open and try again.'));
    };
  });
}
/** Records an account upload on a saved dynasty without rewriting its world. */
export async function markUploaded(id: string, cloudRevision: number, dirty: boolean) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const t = db.transaction('saves', 'readwrite'),
      store = t.objectStore('saves'),
      r = store.get(id);
    r.onsuccess = () => {
      if (r.result) store.put({ ...r.result, cloudRevision, dirty });
    };
    t.oncomplete = () => {
      db.close();
      resolve();
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}
export async function cloudList() {
  const r = await fetch('/api/dynasties');
  if (r.status === 401) return null;
  if (!r.ok) throw Error('Unable to check account saves. Your device saves are available.');
  return (await r.json()) as {
    items: {
      id: string;
      name: string;
      user: string;
      year: number;
      revision: number;
      updated: number;
    }[];
  };
}
// Account saves and checkpoints are packed (save-format.ts) and gzip-compressed.
const PACKED_TYPE = 'application/vnd.cfb-dynasty+gzip';
async function pack(text: string) {
  return new Response(
    new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')),
  ).arrayBuffer();
}
// A sim step checkpoints the world the previous step uploaded, so each world is packed once per
// revision (the simulation worker changes its world in place, so the object alone is not enough).
const packed = new WeakMap<World, { revision: number; bytes: Promise<ArrayBuffer> }>();
/** The world packed and gzip-compressed. Callers get their own copy of the bytes to keep or send. */
export async function packWorld(world: World) {
  let entry = packed.get(world);
  if (!entry || entry.revision !== world.revision) {
    const bytes = pack(JSON.stringify(compactWorld(world)));
    entry = { revision: world.revision, bytes };
    packed.set(world, entry);
    bytes.catch(() => packed.delete(world));
  }
  return (await entry.bytes).slice(0);
}
async function unpack(data: Blob) {
  return new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
/** Reads a world from an account or shared-link response. */
export async function readWorldResponse(r: Response) {
  return {
    world: loadWorld(JSON.parse(await unpack(await r.blob()))),
    revision: Number(r.headers.get('X-Dynasty-Revision')),
  };
}
export async function cloudRead(id: string) {
  const r = await fetch('/api/dynasties/' + id);
  if (!r.ok) throw Error('Unable to load this account save.');
  return readWorldResponse(r);
}
/**
 * Uploads a world to the signed-in account. `bytes` are the world already packed (the simulation
 * worker packs its own copy); without them the world is packed here.
 */
export async function cloudWrite(
  world: Pick<World, 'id' | 'version' | 'name' | 'user' | 'year'> & Partial<World>,
  revision: number,
  bytes?: ArrayBuffer,
) {
  // Signed-out play saves on the device only, so it never needs the account server.
  if (!ownerScope) return null;
  const identity = (await fetch('/api/session', { signal: AbortSignal.timeout(8000) }).then((r) =>
    r.json(),
  )) as { userId: string | null };
  if ((identity.userId || '') !== ownerScope)
    throw Error('Your account changed. Reload before continuing; your device copy is kept.');
  if (!identity.userId) return null;
  const r = await fetch('/api/dynasties/' + world.id, {
    signal: AbortSignal.timeout(20000),
    method: 'PUT',
    headers: {
      'Content-Type': PACKED_TYPE,
      'X-Dynasty-Revision': String(revision),
      // what the account list shows; the server stores the packed world unread
      'X-Dynasty-Meta': encodeURIComponent(
        JSON.stringify({
          id: world.id,
          version: world.version,
          name: world.name,
          user: world.user,
          year: world.year,
        }),
      ),
    },
    body: bytes ?? (await packWorld(world as World)),
  });
  if (r.status === 401) return null;
  const d = (await r.json()) as { error: string; revision: number };
  if (!r.ok)
    throw Error(
      r.status === 409
        ? 'This dynasty changed on another device. Your progress is kept. Open Saves & checkpoints to resolve the conflict.'
        : d.error || 'Account sync paused. Your device copy is safe.',
    );
  return d.revision as number;
}
// Checkpoints are kept packed and compressed: twelve per world add up.
export async function checkpoint(world: World, name: string) {
  const bytes = await packWorld(world),
    db = await database();
  return new Promise<void>((resolve, reject) => {
    const t = db.transaction(['checkpoints', 'checkpoint-meta'], 'readwrite'),
      date = Date.now(),
      id = world.id + '-' + date + '-' + world.revision,
      meta = { id, worldId: world.id, name, date };
    t.objectStore('checkpoints').put({ ...meta, packed: bytes });
    t.objectStore('checkpoint-meta').put(meta);
    const r = t.objectStore('checkpoint-meta').getAll();
    r.onsuccess = () => {
      const list = r.result.filter((x) => x.worldId === world.id).sort((a, b) => b.date - a.date);
      for (const old of list.slice(12)) {
        t.objectStore('checkpoints').delete(old.id);
        t.objectStore('checkpoint-meta').delete(old.id);
      }
    };
    t.oncomplete = () => {
      db.close();
      resolve();
    };
    t.onerror = () => {
      db.close();
      reject(Error(quota(t.error) ? FULL : 'Checkpoint failed. Try again before continuing.'));
    };
  });
}
export async function checkpoints(id: string) {
  const db = await database();
  return new Promise<{ id: string; name: string; date: number }[]>((resolve, reject) => {
    const t = db.transaction('checkpoint-meta', 'readonly'),
      r = t.objectStore('checkpoint-meta').getAll();
    r.onsuccess = () =>
      resolve(r.result.filter((x) => x.worldId === id).sort((a, b) => b.date - a.date));
    r.onerror = () => reject(r.error);
    t.oncomplete = () => db.close();
  });
}
export async function readCheckpoint(id: string) {
  const db = await database();
  const stored = await new Promise<{ packed: ArrayBuffer } | undefined>((resolve, reject) => {
    const t = db.transaction('checkpoints', 'readonly'),
      r = t.objectStore('checkpoints').get(id);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    t.oncomplete = () => db.close();
  });
  if (!stored) throw Error('Checkpoint not found.');
  return loadWorld(JSON.parse(await unpack(new Blob([stored.packed]))));
}
export async function flushPending(onSaved: (id: string, revision: number) => void) {
  const scope = ownerScope;
  if (!scope) return;
  for (const save of await localSaves()) {
    if (!save.dirty) continue;
    if (scope !== ownerScope) throw Error('Account changed. Reload before continuing.');
    const world = await readLocal(save.id);
    const revision = await cloudWrite(world, save.cloudRevision);
    if (revision === null) continue;
    const latest = (await localSaves()).find((s) => s.id === save.id);
    if (latest) {
      await markUploaded(save.id, revision, latest.updated !== save.updated);
      onSaved(save.id, revision);
    }
  }
}
/** Removes a dynasty from this device, with its checkpoints. */
export async function deleteLocal(id: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const t = db.transaction(['saves', 'worlds', 'checkpoints', 'checkpoint-meta'], 'readwrite'),
      meta = t.objectStore('checkpoint-meta').getAll();
    t.objectStore('saves').delete(id);
    t.objectStore('worlds').delete(id);
    meta.onsuccess = () => {
      for (const c of meta.result.filter((x) => x.worldId === id)) {
        t.objectStore('checkpoints').delete(c.id);
        t.objectStore('checkpoint-meta').delete(c.id);
      }
    };
    t.oncomplete = () => {
      db.close();
      unreadable = unreadable.filter((s) => s.id !== id);
      resolve();
    };
    t.onerror = () => {
      db.close();
      reject(Error('Unable to delete this dynasty.'));
    };
  });
}
/** Removes a dynasty from the signed-in account. Signed-out players have nothing to remove. */
export async function cloudDelete(id: string) {
  const r = await fetch('/api/dynasties/' + id, { method: 'DELETE' });
  if (r.status === 401) return;
  if (!r.ok) throw Error(((await r.json()) as { error: string }).error);
}
