import type { HPlayer } from './types';
import { hashSeed } from '../broadcast';

/** Jersey numbers for a roster: the usual basketball numbers, each worn once. */
export function hoopsNumbers(roster: HPlayer[]) {
  const pool = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33],
    out = new Map<string, number>(),
    used = new Set<number>();
  const players = [...roster].sort((a, b) => (a.id < b.id ? -1 : 1));
  // Transfers can bring the same preferred number. Reserve explicit choices before
  // assigning unclaimed numbers so everyone still has one unique game jersey.
  for (const p of players) {
    if (p.number === undefined || used.has(p.number)) continue;
    out.set(p.id, p.number);
    used.add(p.number);
  }
  for (const p of players) {
    if (out.has(p.id)) continue;
    const start = hashSeed(p.id) % pool.length;
    let number = pool
      .slice(start)
      .concat(pool.slice(0, start))
      .find((n) => !used.has(n));
    if (number === undefined) {
      number = 0;
      while (used.has(number) && number < 99) number++;
    }
    used.add(number);
    out.set(p.id, number);
  }
  return out;
}
