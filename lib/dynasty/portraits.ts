// Player portraits: every face is assembled from interchangeable parts. A player's look comes
// from his id unless someone customizes it in the player editor, which saves the part choices on
// the player. Build follows height and weight; the jersey carries his number and school colors.
import type { World, Player } from './engine';
import { seeded, roster } from './engine';
import * as DM from './det-math';

export const PORTRAIT_PARTS = [
  {
    key: 'skin',
    label: 'Skin tone',
    options: ['Porcelain', 'Fair', 'Light', 'Tan', 'Olive', 'Brown', 'Deep brown', 'Ebony'],
  },
  {
    key: 'face',
    label: 'Face shape',
    options: [
      'Square',
      'Rounded',
      'Long',
      'Wide',
      'Tapered',
      'Broad cheeks',
      'Narrow',
      'Strong jaw',
    ],
  },
  {
    key: 'eyes',
    label: 'Eyes',
    options: ['Steady', 'Narrow', 'Wide', 'Heavy-lidded', 'Round', 'Almond', 'Deep-set', 'Bright'],
  },
  {
    key: 'brows',
    label: 'Brows',
    options: ['Flat', 'Thick', 'Arched', 'Angled', 'Thin', 'Bushy', 'Short', 'Raised'],
  },
  {
    key: 'nose',
    label: 'Nose',
    options: ['Straight', 'Broad', 'Narrow', 'Button', 'Long', 'Flat bridge', 'Wide tip', 'Sharp'],
  },
  {
    key: 'mouth',
    label: 'Mouth',
    options: [
      'Neutral',
      'Smile',
      'Smirk',
      'Wide grin',
      'Thin',
      'Full lips',
      'Serious',
      'Open grin',
    ],
  },
  {
    key: 'ears',
    label: 'Ears',
    options: ['Average', 'Small', 'Large', 'Tall', 'Round', 'Low', 'High', 'Flat'],
  },
  {
    key: 'hair',
    label: 'Hair',
    options: [
      'Shaved',
      'Buzz cut',
      'Crew cut',
      'Flat top',
      'High top',
      'Fade',
      'Twists',
      'Short locs',
      'Curly top',
      'Long locs',
    ],
  },
  {
    key: 'hairColor',
    label: 'Hair color',
    options: [
      'Black',
      'Dark brown',
      'Brown',
      'Light brown',
      'Auburn',
      'Blond',
      'Red',
      'Dyed blond',
    ],
  },
  {
    key: 'facial',
    label: 'Facial hair',
    options: [
      'None',
      'Stubble',
      'Mustache',
      'Goatee',
      'Chin strap',
      'Full beard',
      'Mustache and goatee',
      'Soul patch',
    ],
  },
  { key: 'eyeBlack', label: 'Eye black', options: ['None', 'Strips', 'Smudged', 'Thin lines'] },
  {
    key: 'headwear',
    label: 'Headwear',
    options: ['None', 'Team headband', 'White headband', 'Team visor', 'Black visor', 'Durag'],
  },
] as const;
export type PortraitPart = (typeof PORTRAIT_PARTS)[number]['key'];
export type Look = Record<PortraitPart, number>;
export const SKIN_TONES = [
  '#f3d2b9',
  '#e8bb98',
  '#d9a47c',
  '#c48a62',
  '#a97552',
  '#8a5a3c',
  '#6a4330',
  '#4b2f22',
];
export const HAIR_COLORS = [
  '#16130f',
  '#2e2019',
  '#4a3324',
  '#7a5a3e',
  '#7a3a22',
  '#c9a165',
  '#a5462a',
  '#e2d29a',
];
// Odds for each option when a look is drawn from the player's id. Most players wear no
// accessories and no facial hair; bleached and red hair are uncommon.
const ODDS: Partial<Record<PortraitPart, number[]>> = {
  skin: [5, 9, 11, 11, 10, 16, 20, 18],
  hairColor: [46, 26, 12, 6, 3, 3, 1, 3],
  facial: [56, 16, 6, 7, 6, 4, 3, 2],
  eyeBlack: [72, 14, 8, 6],
  headwear: [78, 7, 4, 4, 3, 4],
};
function pick(r: () => number, weights: number[]) {
  let n = r() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((n -= weights[i]) <= 0) return i;
  return weights.length - 1;
}
/** The look a player was born with: drawn from his id, the same in every save. */
export function defaultLook(id: string): Look {
  const r = seeded('portrait:' + id),
    look = {} as Look;
  // The generator's first draws barely vary between similar ids.
  for (let i = 0; i < 4; i++) r();
  for (const part of PORTRAIT_PARTS)
    look[part.key] = pick(r, ODDS[part.key] || part.options.map(() => 1));
  return look;
}
export function lookOf(p: { id: string; look?: number[]; player?: Player }): Look {
  const saved = p.look ?? p.player?.look,
    base = defaultLook(p.player?.id ?? p.id);
  if (!saved) return base;
  PORTRAIT_PARTS.forEach((part, i) => {
    if (Number.isInteger(saved[i])) base[part.key] = saved[i];
  });
  return base;
}
export const lookArray = (look: Look) => PORTRAIT_PARTS.map((part) => look[part.key]);
export function validLook(look: unknown) {
  return (
    Array.isArray(look) &&
    look.length === PORTRAIT_PARTS.length &&
    look.every((n, i) => Number.isInteger(n) && n >= 0 && n < PORTRAIT_PARTS[i].options.length)
  );
}
/** Shoulder and neck widths (in a 100-unit frame) for a player's height and weight. */
export function build(height = 74, weight = 215) {
  const mass = Math.max(0, Math.min(1, (weight - 150) / 200)),
    lean = Math.max(-1, Math.min(1, (height - 74) / 6));
  return {
    shoulders: Math.round((31 + mass * 15 - lean * 1.5) * 10) / 10,
    neck: Math.round((14 + mass * 10) * 10) / 10,
    jaw: 1 + mass * 0.08,
  };
}
const RANGES: Record<string, [number, number][]> = {
  QB: [[1, 19]],
  RB: [
    [1, 9],
    [20, 49],
  ],
  WR: [
    [1, 19],
    [80, 89],
  ],
  TE: [
    [80, 89],
    [40, 49],
  ],
  OL: [[50, 79]],
  DL: [
    [90, 99],
    [50, 79],
  ],
  LB: [
    [40, 59],
    [1, 19],
  ],
  CB: [
    [1, 9],
    [20, 39],
  ],
  S: [
    [20, 49],
    [1, 9],
  ],
  K: [[1, 49]],
  P: [[1, 49]],
};
const numbers = new WeakMap<Player[], Map<string, number>>();
/**
 * Jersey numbers for a roster: a saved number wins, then each player gets a number in his
 * position's usual range that nobody else on the roster wears. A roster bigger than the 100
 * numbers does what college teams do: an offensive and a defensive player share a number,
 * never two players on the same side of the ball.
 */
export const sideOf = (position: string) =>
  ['DL', 'LB', 'CB', 'S'].includes(position) ? 'defense' : 'offense';
export function rosterNumbers(w: World, school: string) {
  return rosterNumbersFor(roster(w, school));
}
export function rosterNumbersFor(ps: Player[]) {
  let map = numbers.get(ps);
  if (map) return map;
  map = new Map();
  const used = { offense: new Set<number>(), defense: new Set<number>() },
    free = (n: number) => !used.offense.has(n) && !used.defense.has(n);
  for (const p of ps)
    if (p.number !== undefined) {
      map.set(p.id, p.number);
      used[sideOf(p.position)].add(p.number);
    }
  // Veterans pick first, so new arrivals take what is free instead of moving anyone.
  for (const p of ps.slice().sort((a, b) => b.year - a.year || DM.byText(a.id, b.id))) {
    if (map.has(p.id)) continue;
    const side = used[sideOf(p.position)],
      pool = (RANGES[p.position] || [[1, 99]]).flatMap(([a, b]) =>
        Array.from({ length: b - a + 1 }, (_, i) => a + i),
      ),
      r = seeded('jersey:' + p.id),
      start = Math.floor(r() * pool.length),
      all = Array.from({ length: 100 }, (_, i) => i),
      ring = pool.map((_, i) => pool[(start + i) % pool.length]);
    // his position's range first (unworn, then worn only on the other side), then anywhere
    const n =
      ring.find(free) ??
      ring.find((x) => !side.has(x)) ??
      all.find(free) ??
      all.find((x) => !side.has(x)) ??
      0;
    side.add(n);
    map.set(p.id, n);
  }
  numbers.set(ps, map);
  return map;
}
export function jerseyNumber(w: World, p: Player) {
  return p.number ?? rosterNumbers(w, p.school).get(p.id);
}
