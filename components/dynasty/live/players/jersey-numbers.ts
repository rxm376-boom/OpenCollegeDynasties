import * as THREE from 'three';
import type { JerseyPrint } from './jersey-labels';

type JerseyKind = 'football' | 'basketball';
type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
type Jersey = {
  digits: THREE.Texture;
  kind: JerseyKind;
  print: JerseyPrint;
  labels: THREE.Texture;
};

const jerseys = new WeakMap<THREE.Material, Jersey>();
let pendingDigits: Promise<THREE.Texture | undefined> | undefined;

/** Both sports share the alpha masks from the football uniform kit. */
export function loadJerseyDigits() {
  return (pendingDigits ??= (async () => {
    const loader = new THREE.ImageLoader();
    const images = await Promise.all(
      Array.from({ length: 10 }, (_, digit) =>
        loader.loadAsync('/assets/players/football/textures/numbers-0/num' + digit + '.png'),
      ),
    );
    const atlas = document.createElement('canvas');
    atlas.width = 640;
    atlas.height = 96;
    const context = atlas.getContext('2d');
    if (!context) throw new Error('Cannot create jersey digit atlas');
    images.forEach((image, digit) =>
      context.drawImage(image, 4, 19, 56, 87, digit * 64 + 4, 4, 56, 87),
    );
    const texture = new THREE.CanvasTexture(atlas);
    texture.flipY = false;
    return texture;
  })().catch((error: unknown) => {
    pendingDigits = undefined;
    console.warn('Could not load player jersey digits', error);
    return undefined;
  }));
}

/** Remove the stock front wordmark and both number placeholders. */
export function cleanBasketballJersey(map: THREE.Texture) {
  const image = map.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (image?.width !== 256 || image.height !== 256) return false;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return false;
  try {
    context.drawImage(image, 0, 0);
    for (const { x, y, width, patchHeight, sampleY } of [
      { x: 29, y: 44, width: 69, patchHeight: 15, sampleY: 61 },
      { x: 48, y: 79, width: 34, patchHeight: 20, sampleY: 99 },
      { x: 177, y: 79, width: 34, patchHeight: 20, sampleY: 99 },
    ]) {
      const patch = context.getImageData(x, y, width, patchHeight);
      const cloth = context.getImageData(x, sampleY, width, patchHeight);
      for (let row = 0; row < patchHeight; row++) {
        for (let col = 0; col < width; col++) {
          const edge = Math.min(row, patchHeight - 1 - row, col, width - 1 - col);
          const blend = Math.min(1, edge / 2);
          const at = (row * width + col) * 4;
          for (let channel = 0; channel < 3; channel++)
            patch.data[at + channel] +=
              (cloth.data[at + channel] - patch.data[at + channel]) * blend;
        }
      }
      context.putImageData(patch, x, y);
    }
    map.image = canvas;
    map.needsUpdate = true;
    return true;
  } catch (error) {
    console.warn('Could not prepare the basketball jersey cloth', error);
    return false;
  }
}

/** Print on the jersey itself and retire the stock number decal surfaces. */
export function prepareFootballJerseyDigits(model: THREE.Object3D) {
  model.traverseVisible((node) => {
    if (!(node instanceof THREE.SkinnedMesh) || Array.isArray(node.material)) return;
    if (/^tN_/.test(node.material.name)) node.visible = false;
    if (node.material.name !== 'torso') return;
    node.geometry.setAttribute('footballJerseyPosition', node.geometry.getAttribute('position'));
  });
}

export function jerseyOf(material: THREE.Material) {
  return jerseys.get(material);
}

export function bindJersey(material: THREE.Material, jersey: Jersey) {
  jerseys.set(material, jersey);
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    compileJersey(shader, jersey, false);
  };
  material.customProgramCacheKey = () => cacheKey + '|jersey-' + jersey.kind;
}

export function compileJersey(shader: Shader, jersey: Jersey, instanced: boolean) {
  const football = jersey.kind === 'football';
  if (!instanced) shader.uniforms.playerJerseyPrint = jersey.print;
  shader.uniforms.jerseyDigits = { value: jersey.digits };
  shader.uniforms.jerseyLabels = { value: jersey.labels };
  shader.vertexShader = shader.vertexShader.replace(
    'void main() {',
    `${football ? 'attribute vec3 footballJerseyPosition; varying vec3 vFootballJersey;' : ''}
     ${instanced ? '' : 'uniform vec3 playerJerseyPrint;'}
     flat varying vec3 vJerseyPrint;
     void main() {
       ${football ? 'vFootballJersey = footballJerseyPosition;' : ''}
       vJerseyPrint = ${instanced ? 'readInstanceJersey()' : 'playerJerseyPrint'};`,
  );
  shader.fragmentShader = shader.fragmentShader.replace(
    'void main() {',
    `uniform sampler2D jerseyDigits;
     uniform sampler2D jerseyLabels;
     flat varying vec3 vJerseyPrint;
     ${football ? 'varying vec3 vFootballJersey;' : ''}
     bool insideJerseyInk(vec2 uv) {
       return min(uv.x, uv.y) >= 0.0 && max(uv.x, uv.y) < 1.0;
     }
     float jerseyInk(vec2 area) {
       float tens = floor(vJerseyPrint.x * 0.1);
       bool right = area.x >= 0.5;
       float digit = tens < 1.0 || right ? mod(vJerseyPrint.x, 10.0) : tens;
       float center = tens < 1.0 ? 0.5 : (right ? 0.75 : 0.25);
       vec2 glyph = vec2((area.x - center) / 0.43 + 0.5, area.y);
       if (!insideJerseyInk(glyph)) return 0.0;
       vec2 texel = vec2(digit * 64.0 + 4.5 + glyph.x * 55.0, 4.5 + glyph.y * 86.0);
       return texture2D(jerseyDigits, texel / vec2(640.0, 96.0)).a;
     }
     float jerseyLabel(float index, vec2 uv) {
       if (index < 0.0 || !insideJerseyInk(uv)) return 0.0;
       vec2 tile = vec2(mod(index, 8.0) * 128.0, floor(index / 8.0) * 24.0);
       return texture2D(jerseyLabels, (tile + uv * vec2(128.0, 24.0)) / 1024.0).a;
     }
     void main() {`,
  );
  const placement = football
    ? `
       bool back = vFootballJersey.z < 0.0;
       float x = back ? -vFootballJersey.x : vFootballJersey.x;
       float y = vFootballJersey.y;
       vec2 numberUv = vec2(0.5 + x / 0.34, (1.565 - y) / 0.235);
       vec2 nameUv = vec2(0.5 + x / 0.36, (1.664 - y) / 0.080);
       vec2 schoolUv = vec2(0.5 + x / 0.30, (1.660 - y) / 0.068);
       bool clothFace = abs(vFootballJersey.z) > 0.041;`
    : `
       vec2 cloth = vMapUv * 256.0;
       bool back = cloth.x >= 128.0;
       float x = cloth.x - (back ? 193.5 : 64.5);
       vec2 numberUv = vec2(0.5 + x / (back ? 52.0 : 36.0), (cloth.y - (back ? 61.0 : 69.0)) / (back ? 32.0 : 20.0));
       vec2 nameUv = vec2(0.5 + x / 83.0, (cloth.y - 30.0) / 13.0);
       vec2 schoolUv = vec2(0.5 + x / 72.0, (cloth.y - 44.0) / 17.0);
       bool clothFace = true;`;
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <color_fragment>',
    `#include <color_fragment>
       ${placement}
       if (clothFace) {
         float textInk = back ? jerseyLabel(vJerseyPrint.y, nameUv) : jerseyLabel(vJerseyPrint.z, schoolUv);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.79, 0.69), max(jerseyInk(numberUv), textInk));
       }`,
  );
}
