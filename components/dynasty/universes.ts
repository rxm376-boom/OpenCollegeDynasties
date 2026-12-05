// The player's universes: complete universe files (conferences, schools and their branding)
// they saved, imported or copied from an online league.
// Each is kept only on this device: the game never stores, ships or publishes one, and its only
// built-in universe is the standard map. Online leagues copy theirs between players' devices.
import * as E from '../../lib/dynasty/engine';
import * as Share from '../../lib/dynasty/universe-share';

export type UniverseSummary = {
  id: string;
  name: string;
  updated: number;
  schools: number;
  conferences: number;
  /** The file's contents key, so the same file copied twice is kept once. */
  key: string;
};
const DB = 'cfb-universe-files';

export const summarize = (id: string, file: E.UniverseFile, updated = Date.now()) => ({
  id,
  name: file.name,
  updated,
  // schools it renames or rebrands, and schools it founded
  schools: file.schools.length + (file.founded?.length ?? 0),
  conferences: file.alignment?.filter((c) => c.tier !== 'fcs').length ?? 0,
  key: E.fileKey(file),
});

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('list', { keyPath: 'id' });
      req.result.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(Error('Unable to open your universes.'));
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest<T> | void) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(['list', 'files'], mode),
      req = fn(tx);
    tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
    tx.onerror = () =>
      reject(
        Error(
          tx.error?.name === 'QuotaExceededError'
            ? 'Your device is out of room. Delete a universe or an old dynasty, then try again.'
            : 'Unable to save your universe.',
        ),
      );
  });
}
const device = {
  all: () =>
    run<UniverseSummary[]>('readonly', (tx) => tx.objectStore('list').getAll()).catch(
      () => [] as UniverseSummary[],
    ),
  file: (id: string) =>
    run<E.UniverseFile | undefined>('readonly', (tx) => tx.objectStore('files').get(id)),
  put: (s: UniverseSummary, file: E.UniverseFile) =>
    run('readwrite', (tx) => {
      tx.objectStore('list').put(s);
      tx.objectStore('files').put(file, s.id);
    }),
  remove: (id: string) =>
    run('readwrite', (tx) => {
      tx.objectStore('list').delete(id);
      tx.objectStore('files').delete(id);
    }),
};
/** Every universe on this device, newest first. */
export async function listUniverses(): Promise<UniverseSummary[]> {
  return (await device.all()).sort((a, b) => b.updated - a.updated);
}
/** A universe's file. */
export async function getUniverse(s: UniverseSummary): Promise<E.UniverseFile> {
  const file = await device.file(s.id).catch(() => undefined);
  if (!file) throw Error('That universe is no longer on this device.');
  return E.validateUniverse(file);
}
export async function saveUniverse(file: E.UniverseFile, id?: string) {
  const s = summarize(id || 'u-' + crypto.randomUUID().toLowerCase(), file);
  await device.put(s, file);
  return s;
}
export async function renameUniverse(s: UniverseSummary, name: string) {
  const file = await getUniverse(s);
  return saveUniverse(E.validateUniverse({ ...file, name }), s.id);
}
export async function deleteUniverse(id: string) {
  await device.remove(id);
}
/** The player's copy of this exact file, if they have one. */
export async function findUniverse(file: E.UniverseFile) {
  const key = E.fileKey(file);
  return (await listUniverses()).find((e) => e.key === key);
}
/** The player's copy of the file with this fingerprint, if they have one. */
export async function universeByKey(key: string) {
  const s = (await listUniverses()).find((e) => e.key === key);
  return s && getUniverse(s);
}
/**
 * A league's universe: the player's own copy of that exact file, or else one copied from another
 * player's device. A member keeps it in My universes; someone only looking (`keep` false) keeps
 * it with Copy. Stops when `signal` aborts.
 */
export async function sharedUniverse(
  address: Share.ShareAddress,
  key: string,
  status: (s: Share.CopyStatus) => void = () => {},
  signal?: AbortSignal,
  keep = true,
) {
  const mine = await universeByKey(key);
  if (mine) return mine;
  const copy = Share.copyUniverse(address, key, status);
  signal?.addEventListener('abort', copy.cancel);
  const file = await copy.done;
  if (keep) await keepUniverse(file);
  return file;
}
/** Keeps a universe (from a league or a dynasty) in the player's universes unless already there. */
export async function keepUniverse(file: E.UniverseFile) {
  return (await findUniverse(file)) ?? saveUniverse(file);
}
/** Saves a universe file to the player's downloads. */
export function downloadUniverse(file: E.UniverseFile) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' })),
    a = document.createElement('a');
  a.href = url;
  a.download =
    (file.name
      .replace(/[^A-Za-z0-9 _-]+/g, '')
      .trim()
      .replace(/\s+/g, '-') || 'universe') + '.universe.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
