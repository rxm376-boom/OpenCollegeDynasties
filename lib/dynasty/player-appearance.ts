import { hashSeed, random } from './broadcast';
import { faceFeatureKey } from './face-features.mjs';

import { validAppearance as validate } from './appearance-schema.mjs';

export type AppearanceSport = 'football' | 'basketball';
export type PlayerAppearance = {
  face: number;
  tone: number;
  hair: number;
  /** Original basketball face texture when the player edits complexion. */
  baseTone?: number;
  /** Signed adjustments from this athlete's own face. */
  features?: Record<string, number>;
  facialHair?: number;
  facialHairColor?: number;
  hairColor?: number;
  eyeColor?: number;
  /** Captured portrait when the edited look has no baked thumbnail. */
  portrait?: string;
};

export function validAppearance(sport: AppearanceSport, value: unknown): value is PlayerAppearance {
  return validate(sport, value);
}

export const basketballHeadMaps = [510, 404, 903, 298, 190, 68, 68] as const;
export const basketballHairPlates = [728, 748, 828, 708, 828, 728] as const;
export const footballToneScale = (tone: number) => [0.52, 0.68, 0.84, 1, 1.2, 1.46, 1.78][tone];

export function sameAppearance(a: PlayerAppearance, b: PlayerAppearance) {
  return (
    a.face === b.face &&
    a.tone === b.tone &&
    a.hair === b.hair &&
    (a.baseTone ?? a.tone) === (b.baseTone ?? b.tone) &&
    (a.facialHair ?? 0) === (b.facialHair ?? 0) &&
    (a.facialHairColor ?? 0) === (b.facialHairColor ?? 0) &&
    (a.hairColor ?? 0) === (b.hairColor ?? 0) &&
    (a.eyeColor ?? 0) === (b.eyeColor ?? 0) &&
    faceFeatureKey(a.features) === faceFeatureKey(b.features)
  );
}

/** Only the editor and roster need the thumbnail. Live match rosters carry the render choices. */
export function appearanceWithoutPortrait({
  portrait: _portrait,
  ...look
}: PlayerAppearance): PlayerAppearance {
  return look;
}

export function withSkinTone(
  sport: AppearanceSport,
  look: PlayerAppearance,
  tone: number,
): PlayerAppearance {
  const next = appearanceWithoutPortrait(look);
  next.tone = tone;
  if (sport === 'basketball') {
    const base = look.baseTone ?? look.tone;
    if (tone === base) delete next.baseTone;
    else next.baseTone = base;
  }
  return next;
}

export function requiresCustomPortrait(sport: AppearanceSport, look: PlayerAppearance) {
  if (
    look.facialHair ||
    look.hairColor ||
    look.eyeColor ||
    Object.values(look.features ?? {}).some((n) => n !== 0)
  )
    return true;
  if (sport === 'football') return look.tone !== 3 || look.hair !== look.face % 12;
  return (look.baseTone ?? look.tone) !== look.tone || look.hair >= basketballHairStyles.length;
}

const faceShape = (index: number) => `appearance_facemorphsB_${index}`;
// Authored variations in mouth, cheek, jaw and nose shape. Keep neutral scalp and attachment points.
export const basketballFaces = [
  { targets: [0, 10], weights: [0.65, 0.35] },
  { targets: [11, 12], weights: [0.7, 0.55] },
  { targets: [4, 9], weights: [0.65, 0.52] },
  { targets: [1, 5], weights: [0.7, 0.55] },
  { targets: [2, 8], weights: [0.7, 0.55] },
  { targets: [3, 6], weights: [0.75, 0.55] },
];
// Linear RGB ratios between the shipped arm texture (0000) and the cheek/chin
// swatches in each head map. The final preset reuses 0068 with 1.12× face exposure.
export const basketballTones = [
  [0.77, 0.86, 1.11],
  [1.29, 1.44, 1.46],
  [1.42, 1.44, 1.65],
  [2.14, 2.47, 2.55],
  [3.25, 4.29, 6.3],
  [3.49, 5.13, 7.2],
  [3.9, 5.74, 8.07],
] as const;

export const basketballHairStyles = [1, 5, 6, 15, 17, 22] as const;

/** Basketball recruit IDs acquire a -p- when they enroll. Use the roster identity throughout. */
export function basketballPortraitParts(id: string) {
  const next = random(hashSeed('basketball:' + id.replace('-r-', '-p-')));
  return {
    face: Math.floor(next() * basketballFaces.length),
    tone: Math.floor(next() * basketballTones.length),
    hair: Math.floor(next() * basketballHairStyles.length),
  };
}

export function basketballAppearance(id: string, saved?: PlayerAppearance) {
  const parts = resolveAppearance('basketball', id, saved);
  const face = basketballFaces[parts.face];
  return {
    face: face.targets.map((index, i) => [faceShape(index), face.weights[i]] as const),
    tone: basketballTones[parts.tone],
    hair: parts.hair,
  };
}

// Each football texture has a matching authored morph profile.
// The shipped set runs from 000 to 519 with texture 233 absent.
export const footballFaces = Array.from({ length: 520 }, (_, i) => i).filter((i) => i !== 233);

export function resolveAppearance(
  sport: AppearanceSport,
  id: string,
  saved?: PlayerAppearance,
): PlayerAppearance {
  if (saved) return saved;
  if (sport === 'basketball') return basketballPortraitParts(id);
  const face =
    footballFaces[Math.floor(random(hashSeed('football:' + id))() * footballFaces.length)];
  return { face, tone: 3, hair: face % 12 };
}

export function playerPortraitUrl(sport: AppearanceSport, id: string, saved?: PlayerAppearance) {
  const root = '/assets/players/portraits/';
  const { face, tone, baseTone, hair, portrait } = resolveAppearance(sport, id, saved);
  if (portrait) return portrait;
  if (sport === 'football') return root + 'football/' + face + '.webp';
  // While rendering a new look, the placeholder must also be a thumbnail that exists.
  const bakedHair = hair < basketballHairStyles.length ? hair : basketballPortraitParts(id).hair;
  return root + 'basketball/' + [face, baseTone ?? tone, bakedHair].join('-') + '.webp';
}
