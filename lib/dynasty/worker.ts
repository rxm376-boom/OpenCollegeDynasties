// The single-player simulation worker. It owns the open dynasty: a click sends only the action,
// the worker applies it, answers with the parts of the world that changed, and then saves the
// world to the device on its own thread. Every load, copy, checkpoint and upload of the open
// world happens here too. A late full-world dynasty is around 50 MB, and copying all of it to the
// page and back on every click froze the page for seconds.
//
// The page gets a light copy: the season archive (career lines, record books and departed
// players), about a third of a late world, stays here and is sent only while a history screen
// that reads it is open (`archive`). So a phone holds the archive once, not twice.
import {
  act,
  createWorld,
  onProgress,
  quickGame,
  quickHoopsGame,
  quickLineup,
  quickTeams,
  uid,
  World,
  Action,
} from './engine';
import type { Sport } from './calendar';
import * as Store from './store';

type Request =
  | { id: number; op: 'create'; input: Parameters<typeof createWorld>[0] }
  | { id: number; op: 'open'; worldId: string }
  | { id: number; op: 'cloudOpen'; worldId: string; current: boolean; replace?: boolean }
  | {
      id: number;
      op: 'copy';
      from: { worldId?: string; scope?: string; checkpointId?: string; world?: World };
      cloudRevision?: number;
    }
  | { id: number; op: 'checkpoint'; label: string }
  | { id: number; op: 'archive'; worldId: string }
  | { id: number; op: 'upload'; worldId: string; cloudRevision: number }
  | { id: number; op: 'flush' }
  | { id: number; op: 'act'; action: Action; checkpoint?: string; cloudRevision: number }
  | { id: number; op: 'owner'; owner: string | null }
  | { id: number; op: 'quickGame'; input: Parameters<typeof quickGame>[0] }
  | { id: number; op: 'quickHoopsGame'; input: Parameters<typeof quickHoopsGame>[0] }
  | { id: number; op: 'quickLineup'; school: string; sport: Sport }
  | { id: number; op: 'quickTeams'; sport?: Sport };

let current: World | null = null;
/** Hash of each top-level part of the world as the page last received it. */
let sent = new Map<string, string>();
/**
 * The device save of the latest action. It starts writing as soon as it is called (the browser
 * copies the world then), so the next action doesn't wait for it; anything that reads or replaces
 * the device copy does.
 */
let saving = Promise.resolve();

/** The world without its season archive, as the page holds it. */
export function light(w: World): World {
  return {
    ...w,
    ...(w.statistics ? { statistics: { ...w.statistics, careers: {}, books: {} } } : {}),
    ...(w.alumni ? { alumni: [] } : {}),
  };
}
const archiveOf = (w: World) => ({
  careers: w.statistics?.careers ?? {},
  books: w.statistics?.books ?? {},
  alumni: w.alumni ?? [],
});

// Two 32-bit FNV-1a passes with different seeds; a collision in both is not a practical concern.
function hash(text: string) {
  let a = 0x811c9dc5,
    b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (a >>> 0).toString(36) + ':' + (b >>> 0).toString(36) + ':' + text.length;
}
function remember(w: World) {
  sent = new Map();
  for (const [k, v] of Object.entries(w)) sent.set(k, hash(JSON.stringify(v) ?? ''));
  return light(w);
}
/** The top-level parts of the world that differ from what the page holds, and the removed ones. */
function changes(w: World) {
  const changed: Record<string, unknown> = {},
    next = new Map<string, string>(),
    shown = light(w) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(w)) {
    const h = hash(JSON.stringify(v) ?? '');
    next.set(k, h);
    if (sent.get(k) !== h) changed[k] = shown[k];
  }
  const removed = [...sent.keys()].filter((k) => !next.has(k));
  sent = next;
  return { changed, removed };
}
function persist(w: World, cloudRevision: number) {
  const save = Store.saveLocal(w, cloudRevision, true, false, true).catch((e: Error) => {
    self.postMessage({ saveError: e.message });
  });
  saving = Promise.all([saving, save]).then(() => {});
}
async function open(w: World) {
  current = w;
  return remember(w);
}
/** A new dynasty branched from `w`: its own id and history line, saved before it opens. */
async function copyOf(w: World, cloudRevision = 0) {
  const copy = structuredClone(w);
  copy.id = 'd-' + uid();
  copy.name = (copy.name + ' — alternate').slice(0, 80);
  copy.createdAt = Date.now();
  copy.lineage = { parent: w.id, created: copy.createdAt };
  copy.revision = 0;
  await Store.saveLocal(copy, cloudRevision, true);
  return copy;
}

// Long steps tell the page what they are doing, at most a few times a second.
let lastProgress = 0;
onProgress((text, share) => {
  const now = Date.now();
  if (now - lastProgress < 250 && share !== 0) return;
  lastProgress = now;
  self.postMessage({ progress: { text, share } });
});

self.onmessage = async (e: MessageEvent<Request>) => {
  const m = e.data;
  try {
    // An action changes the world after its own save has copied it; everything else touches the
    // device copy or the account, so it waits for saves to finish.
    if (m.op === 'act') await Store.saveReady();
    else await saving;
    if (m.op === 'owner') {
      Store.setOwner(m.owner);
      self.postMessage({ id: m.id });
    } else if (m.op === 'create') {
      const w = createWorld(m.input);
      await Store.saveLocal(w, 0, true);
      self.postMessage({ id: m.id, world: await open(w) });
    } else if (m.op === 'quickGame') {
      // built here, off the page's thread; a quick game is never saved
      self.postMessage({ id: m.id, ...quickGame(m.input) });
    } else if (m.op === 'quickHoopsGame') {
      self.postMessage({ id: m.id, ...quickHoopsGame(m.input) });
    } else if (m.op === 'quickLineup') {
      self.postMessage({ id: m.id, lineup: quickLineup(m.sport, m.school) });
    } else if (m.op === 'quickTeams') {
      self.postMessage({ id: m.id, teams: quickTeams(m.sport) });
    } else if (m.op === 'open') {
      // Reading and checking a large world happens here, off the page's thread.
      self.postMessage({ id: m.id, world: await open(await Store.readLocal(m.worldId)) });
    } else if (m.op === 'cloudOpen') {
      // `replace` restores the account copy over a device copy that changed too, after a
      // checkpoint of the device copy.
      if (m.replace && current?.id === m.worldId)
        await Store.checkpoint(current, 'Device copy before account restore');
      const d = await Store.cloudRead(m.worldId);
      await Store.saveLocal(d.world, d.revision, false, !!m.replace);
      self.postMessage({
        id: m.id,
        revision: d.revision,
        world: m.current ? await open(d.world) : null,
      });
    } else if (m.op === 'copy') {
      const source = m.from.world
        ? m.from.world
        : m.from.checkpointId
          ? await Store.readCheckpoint(m.from.checkpointId)
          : m.from.worldId && m.from.worldId !== current?.id
            ? await Store.readLocal(m.from.worldId, m.from.scope)
            : current;
      if (!source) throw Error('The dynasty is not loaded. Try again.');
      self.postMessage({ id: m.id, world: await open(await copyOf(source, m.cloudRevision)) });
    } else if (m.op === 'checkpoint') {
      if (!current) throw Error('The dynasty is not loaded. Try again.');
      await Store.checkpoint(current, m.label);
      self.postMessage({ id: m.id });
    } else if (m.op === 'archive') {
      self.postMessage({
        id: m.id,
        archive: current?.id === m.worldId ? archiveOf(current) : null,
      });
    } else if (m.op === 'upload') {
      // Packs and sends the worker's own copy; the device save says whether it changed since.
      if (!current || current.id !== m.worldId) {
        self.postMessage({ id: m.id, revision: null });
        return;
      }
      const w = current,
        revision = w.revision,
        cloud = await Store.cloudWrite(w, m.cloudRevision);
      if (cloud !== null) await Store.markUploaded(w.id, cloud, current.revision !== revision);
      self.postMessage({ id: m.id, revision: cloud });
    } else if (m.op === 'flush') {
      const saved: { id: string; revision: number }[] = [];
      await Store.flushPending((id, revision) => saved.push({ id, revision }));
      self.postMessage({ id: m.id, saved });
    } else if (m.op === 'act') {
      if (!current) throw Error('The dynasty is not loaded. Try again.');
      if (m.checkpoint) await Store.checkpoint(current, m.checkpoint);
      // The worker's copy is its own, so the action changes it in place.
      current = act(current, m.action, true);
      // Save Schedule is an explicit save. A reload as soon as the editor unlocks must see it.
      const savingSchedule = [
        'footballScheduleSeries',
        'hoopsSchedule',
        'scheduleInvite',
        'scheduleInviteReply',
      ].includes(m.action.type);
      if (savingSchedule) await Store.saveLocal(current, m.cloudRevision, true, false, true);
      self.postMessage({ id: m.id, ...changes(current) });
      if (!savingSchedule) persist(current, m.cloudRevision);
    }
  } catch (error) {
    // A failed action may have changed the worker's copy partway: go back to the device save,
    // which is the page's last good state (the read waits for every earlier action's save).
    if (m.op === 'act' && current) {
      const id = current.id;
      current = null;
      await Store.readLocal(id)
        .then((w) => {
          current = w;
          remember(w);
        })
        .catch(() => {});
    }
    self.postMessage({
      id: m.id,
      error: error instanceof Error ? error.message : 'That did not finish. Try again.',
    });
  }
};
