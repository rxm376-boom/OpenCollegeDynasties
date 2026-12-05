import type { PlayerFrame } from './core';

export type FootFrame = Pick<
  PlayerFrame<string>,
  'id' | 'move' | 'instance' | 'since' | 'dir' | 'cursor' | 'x' | 'y' | 'z' | 'facing' | 'vx' | 'vz'
>;
export type FootHistory<T extends FootFrame = FootFrame> = (
  tick: number,
  slot: number,
) => T | undefined;

export const FOOT_PLANT_LOOKBACK = 48;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const limit = (k: number) => Math.min(1, Math.max(0, k));
export const smooth = (x: number) => {
  const k = limit(x);
  return k * k * (3 - 2 * k);
};

/** Which of n variants a player's move instance plays. */
export function variant(id: string, instance: number, n: number) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ instance, 16777619);
  return (h >>> 0) % Math.max(1, n);
}

/** Finds the instant the support foot landed in the same move instance. */
export function plantFrame<T extends FootFrame>(
  history: FootHistory<T>,
  player: T,
  slot: number,
  tick: number,
  clock: number,
) {
  const at = (stamp: number) => {
    const p = history(stamp, slot);
    return p?.id === player.id &&
      p.instance === player.instance &&
      p.move === player.move &&
      p.since === player.since &&
      p.dir === player.dir
      ? p
      : undefined;
  };
  const last = Math.floor(tick);
  const current = at(last);
  if (!current) return;
  if (clock > current.cursor) {
    const next = at(last + 1);
    if (!next || clock > next.cursor) return;
    return between(current, next, clock, last);
  }
  // At the slowest supported stride, a contact window lasts less than 48 frames.
  let lo = Math.max(player.since, last - FOOT_PLANT_LOOKBACK);
  let hi = last;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const frame = at(mid);
    if (!frame || frame.cursor < clock) lo = mid + 1;
    else hi = mid;
  }
  const high = at(lo);
  if (!high) return;
  if (Math.abs(high.cursor - clock) < 1e-6) return { ...high, tick: lo };
  const low = at(lo - 1);
  if (low && low.cursor <= clock) return between(low, high, clock, lo - 1);
}

function between<T extends FootFrame>(a: T, b: T, clock: number, tick: number) {
  const k = b.cursor === a.cursor ? 1 : limit((clock - a.cursor) / (b.cursor - a.cursor));
  const turn = Math.atan2(Math.sin(b.facing - a.facing), Math.cos(b.facing - a.facing));
  return {
    ...a,
    cursor: clock,
    tick: tick + k,
    x: mix(a.x, b.x, k),
    y: mix(a.y, b.y, k),
    z: mix(a.z, b.z, k),
    facing: a.facing + turn * k,
    vx: mix(a.vx, b.vx, k),
    vz: mix(a.vz, b.vz, k),
  };
}

/** Holds the recent poses needed for foot plants during live play and online rollback. */
export class PoseHistory<T extends { tick: number; players: FootFrame[] }> {
  private readonly frames: (T | undefined)[] = new Array(64);
  private latest = -1;

  push(frame: T) {
    this.frames[frame.tick % this.frames.length] = frame;
    this.latest = frame.tick;
  }

  rewind(tick: number) {
    // Discard the frames the match protocol will play again.
    for (let i = 0; i < this.frames.length; i++) {
      const frame = this.frames[i];
      if (frame && frame.tick >= tick) this.frames[i] = undefined;
    }
    this.latest = Math.min(this.latest, tick - 1);
  }

  frame(tick: number) {
    if (tick < 0 || tick > this.latest) return;
    const found = this.frames[tick % this.frames.length];
    return found?.tick === tick ? found : undefined;
  }

  readonly player: FootHistory = (tick, slot) => this.frame(tick)?.players[slot];
}
