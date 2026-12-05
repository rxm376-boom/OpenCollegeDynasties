import { FACE_FEATURES } from './face-features.mjs';
import { facialHairStyles } from './facial-hair.mjs';
import { hairstyles, hairColors, eyeColors } from './hair-appearance.mjs';

const featureKeys = new Set(FACE_FEATURES.map((feature) => feature.key));
const appearanceKeys = new Set([
  'face',
  'tone',
  'hair',
  'baseTone',
  'features',
  'hairColor',
  'eyeColor',
  'facialHair',
  'facialHairColor',
  'portrait',
]);
const index = (n, length) => Number.isInteger(n) && n >= 0 && n < length;
function validFeatures(features) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return false;
  return Object.entries(features).every(
    ([key, value]) =>
      featureKeys.has(key) && Number.isInteger(value) && value >= -100 && value <= 100,
  );
}

// Used by the browser editor, universe imports, and the server's plain-JS save validator.
export function validAppearance(sport, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { face, tone, baseTone, hair, features, hairColor, eyeColor, portrait } = value;
  const football = sport === 'football';
  if (
    (!football && sport !== 'basketball') ||
    Object.keys(value).some((key) => !appearanceKeys.has(key)) ||
    !index(face, football ? 520 : 6) ||
    (football && face === 233) ||
    !index(tone, 7) ||
    (baseTone !== undefined && (football || !index(baseTone, 7))) ||
    !index(hair, hairstyles(sport).length) ||
    (features !== undefined && !validFeatures(features)) ||
    (value.facialHair !== undefined && !index(value.facialHair, facialHairStyles.length)) ||
    (value.facialHairColor !== undefined &&
      (!index(value.facialHairColor, hairColors.length) ||
        (value.facialHairColor > 0 && !value.facialHair))) ||
    (hairColor !== undefined && !index(hairColor, hairColors.length)) ||
    (eyeColor !== undefined && !index(eyeColor, eyeColors.length))
  )
    return false;
  if (portrait === undefined) return true;
  if (
    typeof portrait !== 'string' ||
    portrait.length > 32791 ||
    (portrait.length - 23) % 4 !== 0 ||
    !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]{19,}={0,2}$/.test(portrait)
  )
    return false;
  const header = atob(portrait.slice(23, 47));
  const bytes =
    ((portrait.length - 23) / 4) * 3 -
    (portrait.endsWith('==') ? 2 : portrait.endsWith('=') ? 1 : 0);
  const riffBytes = new DataView(Uint8Array.from(header, (c) => c.charCodeAt(0)).buffer).getUint32(
    4,
    true,
  );
  return (
    riffBytes + 8 === bytes &&
    header.slice(8, 12) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(header.slice(12, 16))
  );
}
