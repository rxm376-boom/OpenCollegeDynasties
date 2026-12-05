// The player editor: a commissioner tool that changes any player's identity, portrait, physical
// profile, ratings, development trait and contract, and any high school prospect's the same way
// (with stars and composite rating in place of year and contract). Every field is checked against the same
// bounds a save must meet, and the change is announced in the news like other commissioner edits.
import type { World, Player, Recruit, Action } from './engine';
import { newsId } from './engine';
import { POSITIONS, roster, region, rankClass } from './engine';
import { DEV_TRAITS, type DevTrait } from './program';
import { validAppearance, type PlayerAppearance } from './player-appearance';
import { validLook, rosterNumbersFor, sideOf } from './portraits';
import * as RT from './ratings';

export type PlayerPatch = {
  name?: string;
  position?: string;
  state?: string;
  hometown?: string;
  year?: number;
  height?: number;
  weight?: number;
  number?: number;
  ratings?: number[];
  potential?: number;
  dev?: DevTrait | 'auto';
  salary?: number;
  end?: number;
  appearance?: PlayerAppearance;
  look?: number[];
  /** Recruits only: stars and the composite rating. */
  stars?: number;
  rating?: number;
};
const int = (n: unknown, lo: number, hi: number) =>
  Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
type Common = {
  name: string;
  position: string;
  state: string;
  hometown?: string;
  height?: number;
  weight?: number;
  potential: number;
  dev?: DevTrait;
  appearance?: PlayerAppearance;
  look?: number[];
  physicalAge?: number;
};
/** The checks the player and recruit editors share: identity, size, potential, trait, look. */
function applyCommon<T extends Common>(next: T, patch: PlayerPatch) {
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name || name.length > 60) throw Error('Names need 1–60 characters.');
    next.name = name;
  }
  if (patch.position !== undefined) {
    if (!POSITIONS.includes(patch.position)) throw Error('Choose a valid position.');
    next.position = patch.position;
  }
  if (patch.state !== undefined) {
    if (!/^[A-Z]{2}$/.test(patch.state)) throw Error('Use a two-letter state code.');
    next.state = patch.state;
  }
  if (patch.hometown !== undefined) {
    const town = String(patch.hometown).trim();
    if (!town || town.length > 80) throw Error('Hometowns need 1–80 characters.');
    next.hometown = town;
  }
  if (patch.height !== undefined) {
    if (!int(patch.height, 60, 88)) throw Error('Height must be 5-0 to 7-4.');
    next.height = patch.height;
  }
  if (patch.weight !== undefined) {
    if (!int(patch.weight, 130, 420)) throw Error('Weight must be 130–420 lb.');
    next.weight = patch.weight;
  }
  if (patch.potential !== undefined) {
    if (!int(patch.potential, 0, 100)) throw Error('Potential must be 0–100.');
    next.potential = patch.potential;
  }
  if (patch.dev !== undefined) {
    if (patch.dev === 'auto') delete next.dev;
    else if (DEV_TRAITS.includes(patch.dev)) next.dev = patch.dev;
    else throw Error('Choose a development trait.');
  }
  if (patch.appearance !== undefined) {
    if (!validAppearance('football', patch.appearance))
      throw Error('Choose a valid football appearance.');
    next.appearance = structuredClone(patch.appearance);
  }
  if (patch.look !== undefined) {
    if (!validLook(patch.look)) throw Error('Choose an option for every portrait part.');
    next.look = [...patch.look];
  }
}
/** A full set of ratings from the editor, or throws. */
function checkRatings(r: unknown): number[] {
  if (!Array.isArray(r) || r.length !== RT.RATING_COUNT || r.some((n) => !int(n, 1, 99)))
    throw Error('Each rating must be 1–99.');
  return [...r];
}
/** Applies a patch to a copy of the player and returns it, or throws the first problem. */
export function applyPatch(w: World, p: Player, patch: PlayerPatch): Player {
  return applyRosterPatch(roster(w, p.school), w.year, p, patch);
}
export function applyRosterPatch(
  players: Player[],
  year: number,
  p: Player,
  patch: PlayerPatch,
): Player {
  const next: Player = { ...p };
  applyCommon(next, patch);
  if (patch.year !== undefined) {
    if (!int(patch.year, 0, 4)) throw Error('College year must be 1–5.');
    next.year = patch.year;
    next.played = Math.min(next.played, next.year);
  }
  // Hold a new weight: yearly physical growth starts again from this season.
  if (patch.weight !== undefined) next.physicalAge = next.year;
  if (patch.number !== undefined) {
    if (!int(patch.number, 0, 99)) throw Error('Jersey numbers run 0–99.');
    // a number can be shared with a player on the other side of the ball, never the same side
    const mates = new Map(players.map((x) => [x.id, x])),
      taken = [...rosterNumbersFor(players)].find(
        ([id, n]) =>
          id !== p.id &&
          n === patch.number &&
          sideOf(mates.get(id)?.position ?? '') === sideOf(patch.position ?? p.position),
      );
    if (taken) {
      const other = players.find((x) => x.id === taken[0]);
      throw Error(`No. ${patch.number} already belongs to ${other?.name || 'a teammate'}.`);
    }
    next.number = patch.number;
  }
  // his overall is his (new) position's blend of his (new) ratings
  RT.setRatings(next, patch.ratings !== undefined ? checkRatings(patch.ratings) : next.ratings);
  // a training focus belongs to a rating his position counts
  if (next.focus !== undefined && !RT.keyRatings(next.position).includes(next.focus))
    delete next.focus;
  if (next.potential < next.ability) next.potential = next.ability;
  if (patch.salary !== undefined) {
    if (!int(patch.salary, 0, 10000000)) throw Error('Annual pay must be $0–$10M.');
    next.salary = patch.salary;
  }
  if (patch.end !== undefined) {
    if (!int(patch.end, year, year + 6)) throw Error('Choose a contract end within six years.');
    next.end = patch.end;
  }
  return next;
}
/** A high school prospect's overall: his position's blend of his ratings. */
export const recruitOverall = (p: Recruit) => RT.overall(p.position, p.ratings);
/** The same for a high school prospect, adding stars and the composite rating. */
export function applyRecruitPatch(p: Recruit, patch: PlayerPatch): Recruit {
  if (p.player) throw Error('Edit a transfer from his player card.');
  const next: Recruit = { ...p, preferences: { ...p.preferences } };
  applyCommon(next, patch);
  if (patch.ratings !== undefined) next.ratings = checkRatings(patch.ratings);
  if (patch.stars !== undefined) {
    if (!int(patch.stars, 2, 5)) throw Error('Stars run 2–5.');
    next.stars = patch.stars;
  }
  if (patch.rating !== undefined) {
    const n = Number(patch.rating);
    if (!Number.isFinite(n) || n < 40 || n > 100) throw Error('Composite ratings run 40–100.');
    next.rating = Math.round(n * 100) / 100;
  }
  if (patch.state !== undefined) next.preferences.region = region(next.state);
  next.potential = Math.max(next.potential, recruitOverall(next));
  return next;
}
/**
 * The fields an athletic director may change in a running dynasty: how a player looks and is
 * named. Ratings, size, position, class and contracts are a commissioner's to edit.
 */
export const AD_EDIT_FIELDS = ['name', 'number', 'hometown', 'look', 'appearance'] as const;
function allowedPatch(w: World, patch: PlayerPatch) {
  if (w.commissioner) return patch;
  const extra = Object.keys(patch).filter(
    (k) => !(AD_EDIT_FIELDS as readonly string[]).includes(k),
  );
  if (extra.length) throw Error('Only a commissioner can change ratings, size or contracts.');
  return patch;
}
export function editorAction(w: World, a: Action) {
  if (a.type === 'editRecruit') return editRecruit(w, a);
  if (a.type !== 'editPlayer') return false;
  if (w.league) throw Error('Player edits are off in online leagues.');
  const i = w.players.findIndex((p) => p.id === a.id);
  if (i < 0) throw Error('Player not found.');
  const before = w.players[i],
    after = applyPatch(w, before, allowedPatch(w, (a.patch || {}) as PlayerPatch));
  w.players = w.players.map((p, j) => (j === i ? after : p));
  if (!w.commissioner) return true;
  w.news.unshift({
    id: newsId(w, 'editor'),
    year: w.year,
    title: 'Commissioner edit',
    detail: after.name + ' (' + after.school + ') updated in the player editor.',
  });
  w.news = w.news.slice(0, 70);
  return true;
}
function editRecruit(w: World, a: Action) {
  if (w.league) throw Error('Recruit edits are off in online leagues.');
  const i = w.recruits.findIndex((p) => p.id === a.id);
  if (i < 0) throw Error('Recruit not found.');
  const after = applyRecruitPatch(w.recruits[i], allowedPatch(w, (a.patch || {}) as PlayerPatch));
  w.recruits = w.recruits.map((p, j) => (j === i ? after : p));
  rankClass(w.recruits);
  if (!w.commissioner) return true;
  w.news.unshift({
    id: newsId(w, 'recruit-editor'),
    year: w.year,
    title: 'Commissioner edit',
    detail:
      after.name + ' (' + after.position + ', ' + after.state + ') updated in the recruit editor.',
  });
  w.news = w.news.slice(0, 70);
  return true;
}
