import * as THREE from 'three';
import { basketballTones } from '../../../../lib/dynasty/player-appearance';

type Controls = { gain: { value: THREE.Vector3 }; beardPlate: { value: number } };
const active = new WeakMap<THREE.MeshStandardMaterial, Controls>();

/** All six head photographs use the same 256px facial, eye and dental UV islands.
 * Keep the lips, brows, photographed eyes and separate eye/teeth plates in their
 * original pigment while the skin follows the same linear-light ratios as the limbs. */
export function configureBasketballComplexion(
  material: THREE.MeshStandardMaterial,
  base: number,
  tone: number,
) {
  let controls = active.get(material);
  if (!controls) {
    if (base === tone) return;
    controls = { gain: { value: new THREE.Vector3() }, beardPlate: { value: 0 } };
    const { gain, beardPlate } = controls;
    const compile = material.onBeforeCompile;
    const oldKey = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.complexionGain = gain;
      shader.uniforms.complexionBeardPlate = beardPlate;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform vec3 complexionGain;
           uniform float complexionBeardPlate;
           float keepFeature(vec2 offset, vec2 radius) {
             return 1.0 - smoothstep(0.72, 1.12, length(offset / radius));
           }
           void main() {`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           #ifdef USE_MAP
             vec2 facePx = vMapUv * 256.0;
             float eyeX = abs(facePx.x - 128.0) - 32.0;
             float eyes = keepFeature(vec2(eyeX, facePx.y - 101.0), vec2(16.0, 5.0));
             float brows = keepFeature(vec2(eyeX, facePx.y - 88.0), vec2(22.0, 5.0));
             float lips = keepFeature(facePx - vec2(128.0, 155.0), vec2(29.0, 10.0));
             // Follow the V-shaped lower edge of the neck, between the accessory islands.
             float neckEnd = 222.0 + 0.30 * max(0.0, 108.0 - abs(facePx.x - 128.0));
             float skin = (1.0 - max(lips, max(brows, eyes))) * (1.0 - smoothstep(neckEnd, neckEnd + 2.0, facePx.y));
             // Plate 0903 includes a beard and cropped hair in the photograph.
             float luminance = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
             float darkHair = (1.0 - smoothstep(0.008, 0.04, luminance)) * complexionBeardPlate;
             diffuseColor.rgb *= mix(vec3(1.0), complexionGain, skin * (1.0 - darkHair));
           #endif`,
        );
    };
    material.customProgramCacheKey = () => oldKey + '|basketball-complexion';
    material.needsUpdate = true;
    active.set(material, controls);
  }
  const source = basketballTones[base];
  const target = basketballTones[tone];
  controls.gain.value.set(target[0] / source[0], target[1] / source[1], target[2] / source[2]);
  controls.beardPlate.value = base === 2 ? 1 : 0;
}
