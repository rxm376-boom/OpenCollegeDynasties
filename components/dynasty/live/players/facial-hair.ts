import { ImageLoader, type Texture } from 'three';
import { facialHairStyles } from '../../../../lib/dynasty/facial-hair.mjs';
import { hairColors } from '../../../../lib/dynasty/hair-appearance.mjs';
import type { AppearanceSport } from '../../../../lib/dynasty/player-appearance';

/** Add only the strands from the selected plate to this athlete's original face texture. */
export async function applyFacialHair(
  texture: Texture,
  sport: AppearanceSport,
  style: number,
  color = 0,
) {
  const plate = facialHairStyles[style];
  if (!plate?.rect || !plate.texture || !plate.skinRed) return;
  const image: HTMLImageElement = await new ImageLoader().loadAsync(
    '/assets/players/basketball/textures/texture-' +
      String(plate.texture).padStart(4, '0') +
      '.png',
  );
  const mask = document.createElement('canvas');
  mask.width = image.width;
  mask.height = image.height;
  const ink = mask.getContext('2d')!;
  ink.drawImage(image, 0, 0);
  const pixels = ink.getImageData(0, 0, mask.width, mask.height);
  const rgb = parseInt(color ? hairColors[color].swatch.slice(1) : '2c201b', 16);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const red = pixels.data[i];
    const coverage = Math.max(
      0,
      Math.min(1, (1.35 * (plate.skinRed - 18 - red)) / (plate.skinRed - 26)),
    );
    const shade = 1.13 - coverage * 0.28;
    pixels.data[i] = (rgb >> 16) * shade;
    pixels.data[i + 1] = ((rgb >> 8) & 255) * shade;
    pixels.data[i + 2] = (rgb & 255) * shade;
    pixels.data[i + 3] *= coverage;
  }
  ink.putImageData(pixels, 0, 0);

  const source = texture.image as HTMLImageElement;
  const atlas = document.createElement('canvas');
  atlas.width = source.width;
  atlas.height = source.height;
  const ctx = atlas.getContext('2d')!;
  ctx.drawImage(source, 0, 0);
  const [x, y, width, height] = plate.rect;
  // Register to the two rigs' lip centers and their different horizontal/vertical UV scales.
  const football = sport === 'football';
  ctx.scale(atlas.width / 256, atlas.height / 256);
  ctx.translate(128, football ? 147 : 155);
  if (football) ctx.scale(1.25, 1.15);
  ctx.drawImage(mask, x - 128, y - 155, width, height);
  texture.image = atlas;
  texture.needsUpdate = true;
}
