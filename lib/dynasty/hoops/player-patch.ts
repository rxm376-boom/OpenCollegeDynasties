// Shared by the dynasty editor and roster generation for a custom universe.
import type { DevTrait, HPlayer, HRecruit, Pos } from './types';
import { POSITIONS, RATING_COUNT } from './types';
import { overall, keyRatings } from './players';
import { validAppearance, type PlayerAppearance } from '../player-appearance';
import {
  resolveBasketballStyles,
  validBasketballStyles,
  type SavedBasketballStyles,
} from './player-styles';
import { hoopsNumbers } from './numbers';

export type HoopsPatch = {
  number?: number;
  wt?: number;
  appearance?: PlayerAppearance;
  styles?: SavedBasketballStyles;
  name?: string;
  pos?: Pos;
  ht?: number;
  state?: string;
  /** Country for an international player; empty clears it. */
  intl?: string;
  r?: number[];
  pot?: number;
  dev?: DevTrait;
  /** Players only. */
  year?: number;
  /** Prospects only: stars and the 0.70–1.00 composite. */
  stars?: number;
  rating?: number;
};
const DEVS: DevTrait[] = ['normal', 'impact', 'star', 'elite'];
const int = (n: unknown, lo: number, hi: number) =>
  Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;

/** Applies a patch to a copy of a player or prospect and returns it, or throws the first problem. */
export function applyHoopsPatch<T extends HPlayer | HRecruit>(
  p: T,
  patch: HoopsPatch,
  roster?: HPlayer[],
): T {
  const next = { ...p, r: [...p.r] },
    prospect = !('school' in p);
  if (patch.appearance !== undefined) {
    if (!validAppearance('basketball', patch.appearance))
      throw Error('Choose a valid basketball appearance.');
    next.appearance = structuredClone(patch.appearance);
  }
  if (patch.wt !== undefined) {
    if (!int(patch.wt, 150, 360)) throw Error('Weight must be 150–360 lb.');
    next.wt = patch.wt;
  }
  if (patch.number !== undefined) {
    if (prospect || !int(patch.number, 0, 99))
      throw Error('Choose a roster jersey number from 0–99.');
    const taken =
      roster && [...hoopsNumbers(roster)].find(([id, n]) => id !== p.id && n === patch.number);
    if (taken) throw Error('No. ' + patch.number + ' already belongs to a teammate.');
    (next as HPlayer).number = patch.number;
  }
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name || name.length > 60) throw Error('Names need 1–60 characters.');
    next.name = name;
  }
  if (patch.pos !== undefined) {
    if (!POSITIONS.includes(patch.pos)) throw Error('Choose a valid position.');
    next.pos = patch.pos;
    // a training focus belongs to a rating his position counts
    if ('focus' in next && next.focus !== undefined && !keyRatings(next.pos).includes(next.focus))
      delete next.focus;
  }
  if (patch.ht !== undefined) {
    if (!int(patch.ht, 60, 92)) throw Error('Height must be 5-0 to 7-8.');
    next.ht = patch.ht;
  }
  if (patch.intl !== undefined) {
    const c = String(patch.intl).trim();
    if (c.length > 40) throw Error('Country names need at most 40 characters.');
    if (c) {
      next.intl = c;
      next.state = '';
    } else delete next.intl;
  }
  if (patch.state !== undefined && !next.intl) {
    if (!/^[A-Z]{2}$/.test(patch.state)) throw Error('Use a two-letter state code.');
    next.state = patch.state;
  }
  if (!next.intl && !next.state) throw Error('Give a home state or a country.');
  if (patch.r !== undefined) {
    if (
      !Array.isArray(patch.r) ||
      patch.r.length !== RATING_COUNT ||
      patch.r.some((n) => !int(n, 1, 99))
    )
      throw Error('Each rating must be 1–99.');
    next.r = [...patch.r];
  }
  if (patch.styles !== undefined) {
    if (!validBasketballStyles(patch.styles))
      throw Error('Choose valid basketball animation styles.');
    next.styles = resolveBasketballStyles(p.id, { ...p.styles, ...patch.styles }, next.r);
  }
  next.ovr = overall(next.pos, next.r);
  if (patch.pot !== undefined) {
    if (!int(patch.pot, 1, 99)) throw Error('Potential must be 1–99.');
    next.pot = patch.pot;
  }
  next.pot = Math.max(next.pot, next.ovr);
  if (patch.dev !== undefined) {
    if (!DEVS.includes(patch.dev)) throw Error('Choose a development trait.');
    next.dev = patch.dev;
  }
  if (patch.year !== undefined) {
    if (prospect) throw Error('Prospects have no class year yet.');
    if (!int(patch.year, 0, 4)) throw Error('Class year must be 1–5.');
    (next as HPlayer).year = patch.year;
  }
  if (patch.stars !== undefined || patch.rating !== undefined) {
    if (!prospect) throw Error('Stars and composite ratings belong to prospects.');
    if (patch.stars !== undefined) {
      if (!int(patch.stars, 2, 5)) throw Error('Stars run 2–5.');
      next.stars = patch.stars;
    }
    if (patch.rating !== undefined) {
      const n = Number(patch.rating);
      if (!Number.isFinite(n) || n < 0.7 || n > 1) throw Error('Composites run 0.7000–1.0000.');
      next.rating = Math.round(n * 10000) / 10000;
    }
  }
  return next as T;
}
