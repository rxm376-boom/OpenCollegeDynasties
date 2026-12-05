import type { Player, World } from './engine';

/**
 * Packed saves (cloud backups, checkpoints) write each portal entry's copy of its player as the
 * fields that differ from that player's roster record, which is most of a full world's
 * transfer window. Loading rebuilds the same copy, key order included, so a packed world reads
 * back exactly as it was.
 *
 * A reference lists the roster record's fields the copy lacks (`$drop`); fields only the copy
 * has follow the record's own, in the copy's order. A copy whose fields are ordered any other
 * way lists them all (`$keys`).
 */
type PlayerRef = { $ref: string; $drop?: string[]; $keys?: string[]; [field: string]: unknown };
type Fields = Record<string, unknown>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const fields = (o: Fields) => Object.keys(o).filter((k) => o[k] !== undefined);

/** The copy's field order as rebuilt from the record, `$drop` and the extra fields. */
function order(live: Fields, ref: PlayerRef) {
  if (ref.$keys) return ref.$keys;
  const kept = fields(live).filter((k) => !ref.$drop?.includes(k));
  return [...kept, ...Object.keys(ref).filter((k) => k[0] !== '$' && live[k] === undefined)];
}

function reference(copy: Fields, live: Fields): PlayerRef {
  const keys = fields(copy),
    ref: PlayerRef = { $ref: live.id as string },
    drop = fields(live).filter((k) => copy[k] === undefined);
  if (drop.length) ref.$drop = drop;
  for (const k of keys) if (!same(copy[k], live[k])) ref[k] = copy[k];
  if (!same(order(live, ref), keys)) {
    delete ref.$drop;
    ref.$keys = keys;
  }
  return ref;
}

/**
 * Long lists of records (players, prospects, alumni), and maps of them (careers), are written
 * as columns: the field names once, then each record's values in that order, with HOLE where a
 * record lacks a field. A record whose fields run in another order is written whole.
 */
const HOLE = '\u0000',
  MIN_ROWS = 32;
const isRecord = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v);
function columns(list: Fields[]) {
  const cols: string[] = [],
    at = new Map<string, number>();
  for (const r of list) for (const k of fields(r)) if (!at.has(k)) at.set(k, cols.push(k) - 1);
  const rows = list.map((r) => {
    const keys = fields(r);
    for (let i = 1; i < keys.length; i++) if (at.get(keys[i])! < at.get(keys[i - 1])!) return r;
    return cols.map((k) => (r[k] === undefined ? HOLE : r[k]));
  });
  return { $cols: cols, $rows: rows };
}
function toColumns(v: unknown): unknown {
  if (Array.isArray(v)) {
    const list = v.map(toColumns);
    return list.length >= MIN_ROWS && list.every(isRecord) ? columns(list as Fields[]) : list;
  }
  if (!isRecord(v)) return v;
  const keys = Object.keys(v),
    values = keys.map((k) => toColumns(v[k]));
  if (keys.length >= MIN_ROWS && values.every(isRecord))
    return { $keys: keys, ...columns(values as Fields[]) };
  const out: Fields = {};
  keys.forEach((k, i) => (out[k] = values[i]));
  return out;
}
function rebuild(cols: string[], rows: unknown[]) {
  return rows.map((row) => {
    if (!Array.isArray(row)) return fromColumns(row);
    const r: Fields = {};
    cols.forEach((k, i) => {
      if (row[i] !== HOLE) r[k] = fromColumns(row[i]);
    });
    return r;
  });
}
function fromColumns(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(fromColumns);
  if (!isRecord(v)) return v;
  if (Array.isArray(v.$cols) && Array.isArray(v.$rows)) {
    const list = rebuild(v.$cols as string[], v.$rows as unknown[]);
    if (!Array.isArray(v.$keys)) return list;
    const out: Fields = {};
    (v.$keys as string[]).forEach((k, i) => (out[k] = list[i]));
    return out;
  }
  const out: Fields = {};
  for (const k of Object.keys(v)) out[k] = fromColumns(v[k]);
  return out;
}

/** The world as packed saves write it, marked `$packed`. Leaves `w` untouched. */
export function compactWorld(w: World): World {
  return { $packed: 1, ...(toColumns(referencePortal(w)) as Fields) } as unknown as World;
}
/** Rebuilds a world written by compactWorld; device saves, kept unpacked, pass through. */
export function expandWorld(w: World): World {
  if (!isRecord(w) || !('$packed' in w)) return w;
  const rest = fromColumns(w) as Fields;
  delete rest.$packed;
  return expandPortal(rest as unknown as World);
}

function referencePortal(w: World): World {
  if (!w.transfers?.some((t) => t.player)) return w;
  const players = new Map<string, Player>();
  for (const p of w.players) if (!players.has(p.id)) players.set(p.id, p);
  return {
    ...w,
    transfers: w.transfers.map((t) => {
      const live = t.player && players.get(t.player.id);
      if (!live) return t;
      const ref = reference(t.player as unknown as Fields, live as unknown as Fields);
      return { ...t, player: ref as unknown as Player };
    }),
  };
}

function expandPortal(w: World): World {
  const isRef = (p: unknown): p is PlayerRef =>
    !!p && typeof p === 'object' && typeof (p as PlayerRef).$ref === 'string';
  if (!Array.isArray(w?.transfers) || !w.transfers.some((t) => isRef(t.player))) return w;
  const players = new Map<string, Player>();
  for (const p of w.players) if (!players.has(p.id)) players.set(p.id, p);
  return {
    ...w,
    transfers: w.transfers.map((t) => {
      if (!isRef(t.player)) return t;
      const ref = t.player,
        live = players.get(ref.$ref) as unknown as Fields | undefined;
      if (!live) throw Error('Invalid dynasty save: portal player.');
      const player: Fields = {};
      for (const k of order(live, ref)) {
        const own = Object.prototype.hasOwnProperty.call(ref, k);
        player[k] = structuredClone(own ? ref[k] : live[k]);
      }
      return { ...t, player: player as unknown as Player };
    }),
  };
}
