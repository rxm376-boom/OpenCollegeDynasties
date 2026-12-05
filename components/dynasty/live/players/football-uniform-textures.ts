import * as THREE from 'three';

type TextureImage = CanvasImageSource & { width: number; height: number };
type EditPixels = (pixels: Uint8ClampedArray, width: number) => void;

function editTexture(texture: THREE.Texture, width: number, height: number, edit: EditPixels) {
  const image = texture.image as TextureImage | undefined;
  if (image?.width !== width || image.height !== height) return;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;
  try {
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height);
    edit(pixels.data, width);
    context.putImageData(pixels, 0, 0);
    texture.image = canvas;
    texture.needsUpdate = true;
  } catch (error) {
    console.warn('Could not prepare the football uniform texture', error);
  }
}

function matchCalfFabric(pixels: Uint8ClampedArray, width: number) {
  // The rear calf samples the light knit strip at the bottom of the atlas.
  // Match its base color to the front fabric while keeping the weave.
  const fabricRow = 81;
  const knitRow = 86;
  const height = pixels.length / (width * 4);
  for (let y = fabricRow + 1; y < height; y++) {
    const knitOffset = Math.max(y, knitRow) * width;
    const seamBlend = Math.min(1, (y - fabricRow) / (knitRow - fabricRow));
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      const knit = (knitOffset + x) * 4;
      const fabric = (fabricRow * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const gray = 147 + (pixels[knit + channel] - 232) * 0.72;
        pixels[to + channel] = pixels[fabric + channel] * (1 - seamBlend) + gray * seamBlend;
      }
    }
  }
}

function evenUpperBack(
  pixels: Uint8ClampedArray,
  width: number,
  cloth: readonly [number, number, number],
  strength: number,
) {
  // The upper-back UVs sample a collar motif in the middle of the torso atlas.
  // Fade its baked color and relief into the surrounding jersey.
  const left = 123,
    right = 365,
    top = 214,
    bottom = 333;
  const feather = 20;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const edge = Math.min(x - left, right - x, y - top, bottom - y);
      const blend = Math.min(1, edge / feather) * strength;
      const offset = (y * width + x) * 4;
      for (const [channel, color] of cloth.entries())
        pixels[offset + channel] += (color - pixels[offset + channel]) * blend;
    }
  }
}

/** Calibrate the shared player maps once, before mesh batching and actor clones. */
export function prepareFootballUniformTextures(model: THREE.Object3D) {
  const edited = new Set<THREE.Texture>();
  const apply = (texture: THREE.Texture | null, size: number, edit: EditPixels) => {
    if (!texture || edited.has(texture)) return;
    edited.add(texture);
    editTexture(texture, size, size, edit);
  };
  model.traverseVisible((node) => {
    if (
      !(node instanceof THREE.SkinnedMesh) ||
      !(node.material instanceof THREE.MeshStandardMaterial)
    )
      return;
    const material = node.material;
    if (material.name === 'thighKnee_Left' || material.name === 'thighKnee_Rt') {
      apply(material.map, 128, matchCalfFabric);
    } else if (material.name === 'torso') {
      apply(material.map, 512, (pixels, width) =>
        evenUpperBack(pixels, width, [128, 128, 128], 0.86),
      );
      apply(material.normalMap, 512, (pixels, width) =>
        evenUpperBack(pixels, width, [128, 128, 255], 0.76),
      );
    }
  });
}
