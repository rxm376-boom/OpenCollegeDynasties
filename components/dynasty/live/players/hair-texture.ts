import * as THREE from 'three';

const root = '/assets/players/';
const images = new THREE.ImageLoader();
let palette: Promise<Uint8ClampedArray> | undefined;

function pixels(image: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, image.width, image.height);
}

function texture(pixels: Uint8Array, width: number, height: number) {
  const map = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

export async function footballHairTexture(model: number) {
  // Row 16 of the shipped skin-palettes.png supplies a neutral dark hair palette.
  // Read its 256 entries once; every selected haircut only loads a 128px index map.
  palette ??= images
    .loadAsync(root + 'football/appearance/hair-palette.png')
    .then((image) => pixels(image).data)
    .catch((error) => {
      palette = undefined;
      throw error;
    });
  const [colors, image] = await Promise.all([
    palette,
    images.loadAsync(
      root + 'football/hair/hair-' + String(model).padStart(2, '0') + '-indices.png',
    ),
  ]);
  const indices = pixels(image).data;
  const rgba = new Uint8Array(indices.length);
  // The console index page combines strands, scalp and skin swatches; those
  // skin indices should never be drawn onto the hair surface as foreheads or highlights.
  // Use the decoded plate's strand relief, compressed to a neutral hair pigment.
  const shade = new Float32Array(image.width * image.height);
  for (let i = 0; i < shade.length; i++) {
    const at = indices[i * 4] * 4;
    const luma = 0.3 * colors[at] + 0.56 * colors[at + 1] + 0.14 * colors[at + 2];
    shade[i] = colors[at + 3] > 48 ? THREE.MathUtils.clamp((luma - 65) / 85, -0.7, 0.7) : -0.12;
  }
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = y * image.width + x;
      const neighbor =
        shade[y * image.width + Math.max(0, x - 1)] + shade[Math.max(0, y - 1) * image.width + x];
      const light = 1 + 0.37 * shade[i] + 0.09 * neighbor;
      rgba.set(
        [Math.round(55 * light), Math.round(42 * light), Math.round(34 * light), 255],
        i * 4,
      );
    }
  }
  const map = texture(rgba, image.width, image.height);
  map.wrapT = THREE.RepeatWrapping;
  return map;
}

export async function basketballHairTexture(plate: number) {
  const image = await images.loadAsync(
    root + 'basketball/textures/texture-' + String(plate).padStart(4, '0') + '.png',
  );
  const { width, height, data } = pixels(image);
  const rgba = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      // The atlas is a cropped hairline for painting onto flat skin. On a modeled
      // haircut, sample the intact strip above the forehead to fill its transparent
      // portions. The mesh supplies the silhouette and remains closed at the temples.
      const sample = ((y % Math.max(1, Math.floor(height * 0.16))) * width + x) * 4;
      const coverage = data[i + 3] / 255;
      const strand = (at: number) => 0.3 * data[at] + 0.56 * data[at + 1] + 0.14 * data[at + 2];
      const shade = coverage * strand(i) + (1 - coverage) * strand(sample);
      rgba[i] = shade * 0.54;
      rgba[i + 1] = shade * 0.42;
      rgba[i + 2] = shade * 0.36;
      rgba[i + 3] = 255;
    }
  }
  const map = texture(rgba, width, height);
  map.repeat.y = 1.7;
  return map;
}
