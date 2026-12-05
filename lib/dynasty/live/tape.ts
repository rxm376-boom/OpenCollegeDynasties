// One side's inputs, tick after tick, packed small: how a live game keeps a person's play in its
// record (football-game.ts, hoops-record.ts) and how online play sends it to the other device
// (versus.ts). Both sports use this one packing, so a record and the wire never disagree about
// what an input was.
//
// The ticks go as runs: a tick that repeats the one before only adds to its run. Each run is a
// flags byte (which fields changed from the run before), its length, then the changed fields: the
// stick and the move as signed bytes, the buttons as a varint, the pick as a signed byte, the
// call's length and characters, the command as a varint. A stick turning with the camera changes a
// little every tick, so ticks where only the stick moves, and by a little, go as a nudge run: its
// length, then one byte a tick holding both steps. The bytes go out as base64.
//
// Every input is kept the way the engine reads it (run.ts cleanInput), so what is packed is what
// was played. Reading back is strict: anything a device could not have packed throws.
import type { Input } from './core';
import { cleanInput } from './run';

const F_STICK = 1,
  F_MOVE = 2,
  F_HELD = 4,
  F_PICK = 8,
  F_CALL = 16,
  F_CMD = 32,
  F_NUDGE = 64,
  F_ALL = F_STICK | F_MOVE | F_HELD | F_PICK | F_CALL | F_CMD;

/** A tick with nothing done: the stick at rest, no buttons, no pick, no call. */
export const rest = (tick: number, side: string): Input => ({
  tick,
  side,
  sx: 0,
  sz: 0,
  mx: 0,
  mz: 0,
  held: 0,
  pick: -1,
  call: '',
});

/** Each side's tape (one input a tick) as each tick's inputs, in side order: a side whose tape
 *  has run out has none on that tick. */
export function tickLists(tapes: readonly (readonly Input[])[]): Input[][] {
  const out: Input[][] = [],
    n = Math.max(0, ...tapes.map((t) => t.length));
  for (let k = 0; k < n; k++) out.push(tapes.flatMap((t) => (t[k] ? [t[k]] : [])));
  return out;
}

/** Whether two inputs read the same to the engine (their tick and side aside). */
export const sameInput = (a: Input, b: Input) =>
  a.sx === b.sx &&
  a.sz === b.sz &&
  a.mx === b.mx &&
  a.mz === b.mz &&
  a.held === b.held &&
  a.pick === b.pick &&
  a.call === b.call &&
  (a.cmd ?? 0) === (b.cmd ?? 0);

/** Whether `b` is `a` with only the stick moved, each axis by -8 to 7. */
const nudge = (a: Input, b: Input) =>
  !b.call &&
  !b.cmd &&
  a.mx === b.mx &&
  a.mz === b.mz &&
  a.held === b.held &&
  a.pick === b.pick &&
  b.sx - a.sx >= -8 &&
  b.sx - a.sx <= 7 &&
  b.sz - a.sz >= -8 &&
  b.sz - a.sz <= 7 &&
  (a.sx !== b.sx || a.sz !== b.sz);

/** Packs one side's inputs, a tick each in order (each cleaned as the engine reads it). */
export function packInputs(given: readonly Input[]): string {
  const list = given.map((i) => cleanInput(i));
  const out: number[] = [];
  const varint = (v: number) => {
    let x = v >>> 0;
    while (x >= 0x80) {
      out.push((x & 0x7f) | 0x80);
      x >>>= 7;
    }
    out.push(x);
  };
  const byte = (v: number) => out.push(v & 0xff);
  let prev: Input = rest(0, '');
  let i = 0;
  while (i < list.length) {
    const c = list[i];
    if (nudge(prev, c)) {
      let n = 1;
      while (i + n < list.length && nudge(list[i + n - 1], list[i + n])) n++;
      byte(F_NUDGE);
      varint(n);
      for (let k = 0; k < n; k++) {
        const a = k ? list[i + k - 1] : prev,
          b = list[i + k];
        byte(((b.sx - a.sx + 8) << 4) | (b.sz - a.sz + 8));
      }
      prev = list[i + n - 1];
      i += n;
      continue;
    }
    let count = 1;
    while (i + count < list.length && sameInput(list[i + count], c)) count++;
    let flags = 0;
    if (prev.sx !== c.sx || prev.sz !== c.sz) flags |= F_STICK;
    if (prev.mx !== c.mx || prev.mz !== c.mz) flags |= F_MOVE;
    if (prev.held !== c.held) flags |= F_HELD;
    if (prev.pick !== c.pick) flags |= F_PICK;
    if (c.call) flags |= F_CALL;
    if (c.cmd) flags |= F_CMD;
    byte(flags);
    varint(count);
    if (flags & F_STICK) {
      byte(c.sx);
      byte(c.sz);
    }
    if (flags & F_MOVE) {
      byte(c.mx);
      byte(c.mz);
    }
    if (flags & F_HELD) varint(c.held);
    if (flags & F_PICK) byte(c.pick);
    if (flags & F_CALL) {
      varint(c.call.length);
      for (const ch of c.call) byte(ch.charCodeAt(0));
    }
    if (flags & F_CMD) varint(c.cmd!);
    prev = c;
    i += count;
  }
  let bin = '';
  for (const b of out) bin += String.fromCharCode(b);
  return btoa(bin);
}

const invalid = () => Error('That game record is not valid.');

/**
 * One side's inputs back, a tick each, for `side` and numbered from `first`. At most `max` ticks;
 * anything a device could not have packed (broken text, unknown flags, a stick off the pad, too
 * many ticks) throws.
 */
export function unpackInputs(text: unknown, side: string, max: number, first = 0): Input[] {
  if (typeof text !== 'string') throw invalid();
  let bin: string;
  try {
    bin = atob(text);
  } catch {
    throw invalid();
  }
  const list: Input[] = [];
  let at = 0;
  const byte = () => {
    if (at >= bin.length) throw invalid();
    return bin.charCodeAt(at++);
  };
  const signed = () => {
    const b = byte();
    return b > 127 ? b - 256 : b;
  };
  const varint = () => {
    let v = 0,
      place = 1;
    for (let k = 0; k < 5; k++, place *= 128) {
      const b = byte();
      v += (b & 0x7f) * place;
      if (!(b & 0x80)) return v;
    }
    throw invalid();
  };
  const axis = () => {
    const v = signed();
    if (v < -100 || v > 100) throw invalid();
    return v;
  };
  const push = (i: Input) => {
    if (list.length >= max) throw invalid();
    list.push({ ...i, tick: first + list.length });
  };
  let cur = rest(0, side);
  while (at < bin.length) {
    const flags = byte(),
      count = varint();
    if (count < 1 || list.length + count > max) throw invalid();
    if (flags === F_NUDGE) {
      for (let k = 0; k < count; k++) {
        const b = byte(),
          sx = cur.sx + (b >> 4) - 8,
          sz = cur.sz + (b & 15) - 8;
        if (Math.abs(sx) > 100 || Math.abs(sz) > 100) throw invalid();
        cur = { ...cur, call: '', sx, sz };
        delete cur.cmd;
        push(cur);
      }
      continue;
    }
    if (flags & ~F_ALL) throw invalid();
    const next: Input = { ...cur, call: '' };
    delete next.cmd;
    if (flags & F_STICK) {
      next.sx = axis();
      next.sz = axis();
    }
    if (flags & F_MOVE) {
      next.mx = axis();
      next.mz = axis();
    }
    if (flags & F_HELD) next.held = varint() >>> 0;
    if (flags & F_PICK) {
      next.pick = signed();
      if (next.pick < -1 || next.pick >= 64) throw invalid();
    }
    if (flags & F_CALL) {
      const n = varint();
      if (n < 1 || n > 40) throw invalid();
      let call = '';
      for (let k = 0; k < n; k++) {
        const c = byte();
        if (c < 0x20 || c > 0x7e) throw invalid();
        call += String.fromCharCode(c);
      }
      next.call = call;
    }
    if (flags & F_CMD) {
      const cmd = varint();
      if (!(cmd > 0 && cmd < 0x1000000)) throw invalid();
      next.cmd = cmd;
    }
    for (let k = 0; k < count; k++) push(next);
    cur = next;
  }
  return list;
}
