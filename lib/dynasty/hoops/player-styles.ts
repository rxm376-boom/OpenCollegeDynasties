import { rimFinishes } from '../live/basketball-rim-finishes.mjs';
import { basketballStyleOptions } from './style-options.mjs';
import { R, type HSportState } from './types';

export { basketballStyleOptions, validBasketballStyles } from './style-options.mjs';
export type BasketballStyle = Extract<keyof typeof basketballStyleOptions, string>;
export type BasketballStyles = Record<BasketballStyle, string>;
export type SavedBasketballStyles = Partial<BasketballStyles>;
export type BasketballStylePreview = { style: BasketballStyle; choice: string };
export const basketballStyles = Object.keys(basketballStyleOptions) as BasketballStyle[];

function hashStyle(key: string) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

type FinishStyle = 'dunk' | 'layup';
export function eligibleBasketballFinish(difficulty: string, rating: number) {
  return (
    difficulty === 'basic' ||
    (difficulty === 'athletic' && rating >= 65) ||
    (difficulty === 'advanced' && rating >= 80)
  );
}

/** The catalog can contain no basic dunks. A weaker player can still have a preferred dunk
 * in the editor; the live game checks his skill and the approach before playing that finish. */
function poolsFor(style: FinishStyle) {
  const all = rimFinishes.filter((finish) => finish.style === style);
  const athletic = all.filter((finish) => eligibleBasketballFinish(finish.difficulty, 65));
  const basic = all.filter((finish) => eligibleBasketballFinish(finish.difficulty, 0));
  const lessDemanding = athletic.length ? athletic : all;
  return [basic.length ? basic : lessDemanding, lessDemanding, all];
}
const pools = { dunk: poolsFor('dunk'), layup: poolsFor('layup') };

function styleSeed(id: string) {
  // The same athlete has a prospect ID before signing and a roster ID afterwards.
  return id.replace(/^mbb-p-(\d{4}-\d+)$/, 'mbb-r-$1');
}

function generatedChoice(seed: string, style: BasketballStyle, ratings?: readonly number[]) {
  const roll = hashStyle(seed + ':style:' + style);
  if (style === 'dunk' || style === 'layup') {
    const skill = ratings?.[style === 'dunk' ? R.DNK : R.INS] ?? 0;
    const tier = eligibleBasketballFinish('advanced', skill)
      ? 2
      : eligibleBasketballFinish('athletic', skill)
        ? 1
        : 0;
    const candidates = pools[style][tier];
    return candidates[roll % candidates.length].id;
  }
  const { options } = basketballStyleOptions[style];
  return options[roll % options.length][0];
}

export function generateBasketballFinishes(id: string, ratings: readonly number[]) {
  const seed = styleSeed(id);
  return {
    dunk: generatedChoice(seed, 'dunk', ratings),
    layup: generatedChoice(seed, 'layup', ratings),
  };
}

/** Starting ratings shape a player's signature finishes. The saved choices stay with the athlete. */
export function generateBasketballStyles(
  id: string,
  ratings?: readonly number[],
): BasketballStyles {
  const seed = styleSeed(id);
  return Object.fromEntries(
    basketballStyles.map((style) => [style, generatedChoice(seed, style, ratings)]),
  ) as BasketballStyles;
}

/** Fill only missing choices; older profiles retain each explicitly saved style. */
export function resolveBasketballStyles(
  id: string,
  stored?: SavedBasketballStyles,
  ratings?: readonly number[],
  inherited?: SavedBasketballStyles,
): BasketballStyles {
  if (!stored && !inherited) return generateBasketballStyles(id, ratings);
  if (stored && basketballStyles.every((style) => stored[style] !== undefined))
    return stored as BasketballStyles;
  const seed = styleSeed(id);
  return Object.fromEntries(
    basketballStyles.map((style) => [
      style,
      stored?.[style] ?? inherited?.[style] ?? generatedChoice(seed, style, ratings),
    ]),
  ) as BasketballStyles;
}

/**
 * Resolve older save data before future development can change a finishing tier. A transfer's
 * portal ID differs from his roster ID; keep his underlying athlete's choices on both records.
 */
export function restoreBasketballStyles(s?: HSportState) {
  if (!s) return;
  for (const player of s.players) {
    player.styles = resolveBasketballStyles(player.id, player.styles, player.r);
  }
  for (const prospect of [...s.recruits, ...s.transfers]) {
    const player = prospect.player;
    if (player) {
      player.styles = resolveBasketballStyles(player.id, player.styles, player.r, prospect.styles);
      // The portal normally carries just a reference to the athlete. An older copy can also
      // carry presentation choices; only materialize that profile when it was actually saved.
      if (prospect.styles)
        prospect.styles = resolveBasketballStyles(
          player.id,
          prospect.styles,
          player.r,
          player.styles,
        );
    } else {
      prospect.styles = resolveBasketballStyles(prospect.id, prospect.styles, prospect.r);
    }
  }
}

export function basketballStyleIndex(style: BasketballStyle, choice: string) {
  return Math.max(
    0,
    basketballStyleOptions[style].options.findIndex(([id]) => id === choice),
  );
}
