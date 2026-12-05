'use client';
// The season archive (career lines, record books and departed players) stays in the simulation
// worker; the page's world carries it empty. History screens that read it load it while they are
// open, so a phone holds the largest part of a late dynasty once instead of twice.
import { createContext, useContext, useEffect, useState } from 'react';
import type * as E from '../../lib/dynasty/engine';

export type Archive = {
  careers: NonNullable<E.World['statistics']>['careers'];
  books: NonNullable<E.World['statistics']>['books'];
  alumni: NonNullable<E.World['alumni']>;
};
/** Loads the archive for the page's world; null when the world already carries its own. */
export const ArchiveContext = createContext<(w: E.World) => Promise<Archive | null>>(
  async () => null,
);
export const withArchive = (w: E.World, a: Archive): E.World => ({
  ...w,
  ...(w.statistics ? { statistics: { ...w.statistics, careers: a.careers, books: a.books } } : {}),
  alumni: a.alumni,
});
/** The world with its archive, or null while it loads. */
export function useFullWorld(w: E.World): E.World | null {
  const load = useContext(ArchiveContext),
    [full, setFull] = useState<{ from: E.World; world: E.World } | null>(null);
  useEffect(() => {
    let live = true;
    load(w)
      .then((a) => live && setFull({ from: w, world: a ? withArchive(w, a) : w }))
      .catch(() => live && setFull({ from: w, world: w }));
    return () => {
      live = false;
    };
  }, [w, load]);
  return full?.from === w ? full.world : null;
}
