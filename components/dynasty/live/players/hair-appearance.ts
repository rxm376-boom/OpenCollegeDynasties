import * as THREE from 'three';
import { hairColors, eyeColors } from '../../../../lib/dynasty/hair-appearance.mjs';
import {
  footballToneScale,
  type AppearanceSport,
  type PlayerAppearance,
} from '../../../../lib/dynasty/player-appearance';
import { configureBasketballComplexion } from './basketball-complexion';

type Material = THREE.MeshStandardMaterial;
type ColorState = {
  source: Material;
  material: Material;
  color: THREE.Color;
  strength: { value: number };
};
const eyePlates = new WeakMap<Material, THREE.Texture>();
export function registerEyePlate(material: Material, plate: THREE.Texture) {
  eyePlates.set(material, plate);
}
const owned = new WeakMap<THREE.Group, Map<THREE.Mesh, ColorState>>();
type Patch = 'hair' | 'court-eye' | 'field-eye' | 'scalp' | 'field-face';

function colorMaterial(
  mesh: THREE.Mesh,
  patch: Patch,
  faceTexture?: THREE.Texture | null,
): ColorState {
  const source = mesh.material as Material;
  const material = source.clone();
  material.onBeforeCompile = source.onBeforeCompile;
  material.customProgramCacheKey = source.customProgramCacheKey.bind(source);
  const color = new THREE.Color();
  const strength = { value: 0 };
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  if (patch === 'field-face') {
    mesh.material = material;
    return { source, material, color, strength };
  }
  let code: string;
  if (patch === 'court-eye') {
    // UV islands for the two modeled eyeballs lie below the face and outside the skin.
    // The ring leaves the dark pupil, painted limbus and highlights intact.
    code = `
      vec2 uvEye = vMapUv;
      float eyeR = min(length((uvEye - vec2(.074,.959)) / vec2(.024,.024)),
                       length((uvEye - vec2(.222,.959)) / vec2(.024,.024)));
      float iris = smoothstep(.23,.44,eyeR) * (1. - smoothstep(.76,1.,eyeR));
      float lum = dot(diffuseColor.rgb,vec3(.213,.715,.072));
      diffuseColor.rgb = mix(diffuseColor.rgb,playerTint * (.24 + min(lum * 3.2,.65)),iris * tintAmount);`;
  } else if (patch === 'field-eye') {
    // The original optical mesh supplies the shape of the lids. A photographed eye
    // keeps its sclera, pupil, iris texture and catchlights when the eye moves across the face atlas.
    const center = source.name === 'eye_Left' ? '.525' : '.475';
    code = `
      vec2 eyeUv = (vMapUv - vec2(${center},.515)) / vec2(.54,.185) + vec2(.49,.50);
      vec3 photograph = texture2D(footballEye,eyeUv).rgb;
      float radius = length((eyeUv - vec2(.49,.50)) / vec2(.203,.345));
      float iris = smoothstep(.27,.48,radius) * (1. - smoothstep(.80,1.,radius));
      float pigment = dot(photograph,vec3(.213,.715,.072));
      float highlight = smoothstep(.23,.48,pigment);
      vec3 original = texture2D(eyeFace, vec2(${source.name === 'eye_Left' ? '.661' : '.335'},.268)).rgb;
      vec3 nativeTint = mix(vec3(.068,.039,.025),clamp(original,vec3(.014),vec3(.20)),.62);
      vec3 tinted = mix(nativeTint,playerTint,tintAmount) * clamp(pigment * 4.2,.19,.91);
      vec3 eye = mix(photograph,tinted,iris * (1. - highlight));
      diffuseColor = vec4(eye,opacity);`;
    material.transparent = true;
    material.depthWrite = false;
  } else if (patch === 'scalp') {
    code = `
      float relief = dot(diffuseColor.rgb,vec3(.213,.715,.072));
      // Continue the photographed forehead onto the stock skull. The scalp plate
      // supplies the ear details; do not color the ear as part of a hairstyle.
      float u = .50 + clamp(scalpRest.x * 4.9, -.33,.33);
      float v = .018 + .085 * clamp((scalpRest.y - 1.908) * 14.,0.,1.);
      vec3 flesh = texture2D(scalpFace,vec2(u,v)).rgb;
      float detail = clamp(.68 + sqrt(relief) * 1.65, .74, 1.12);
      diffuseColor.rgb = flesh * playerTint * detail;`;
  } else {
    code = `
      float strand = dot(diffuseColor.rgb,vec3(.213,.715,.072));
      vec3 hairInk = playerTint * clamp(pow(strand / ${mesh.userData.hairRig === 'football' ? '.044' : '.036'},.78)*.80,.18,1.75);
      diffuseColor.rgb = mix(diffuseColor.rgb,hairInk,tintAmount);`;
  }
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    if (patch === 'field-eye') {
      shader.uniforms.footballEye = { value: eyePlates.get(source) };
      shader.uniforms.eyeFace = { value: faceTexture };
      shader.fragmentShader =
        'uniform sampler2D footballEye;\nuniform sampler2D eyeFace;\n' + shader.fragmentShader;
    }
    if (patch === 'scalp') {
      shader.uniforms.scalpFace = { value: faceTexture };
      shader.vertexShader =
        'varying vec3 scalpRest;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nscalpRest=position;',
        );
      shader.fragmentShader =
        'varying vec3 scalpRest;\nuniform sampler2D scalpFace;\n' + shader.fragmentShader;
    }
    shader.uniforms.playerTint = { value: color };
    shader.uniforms.tintAmount = strength;
    shader.fragmentShader =
      'uniform vec3 playerTint;\nuniform float tintAmount;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + code);
  };
  material.customProgramCacheKey = () =>
    key + '|appearance-' + patch + '-' + source.name + (mesh.userData.hairRig ?? '');
  mesh.material = material;
  return { source, material, color, strength };
}

/** Keep the underlying atlases/meshes shared. Color edits only update this player's uniforms. */
export function applyHeadColors(
  group: THREE.Group,
  sport: AppearanceSport,
  look: PlayerAppearance,
) {
  const hair = look.hairColor ?? 0,
    eye = look.eyeColor ?? 0,
    base = look.baseTone ?? look.tone;
  let parts = owned.get(group);
  const face = group.children.find(
    (n) => n instanceof THREE.Mesh && n.material?.name === 'face',
  ) as THREE.Mesh<THREE.BufferGeometry, Material> | undefined;
  group.traverse((node) => {
    if (node.userData.underHelmet) return;
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial))
      return;
    const name = node.material.name;
    let patch: Patch;
    if (node.userData.bareScalp) patch = 'scalp';
    else if (node.userData.hair) patch = 'hair';
    else if (sport === 'football' && (name === 'face' || name === 'lashes')) patch = 'field-face';
    else if (sport === 'football' && (name === 'eye_Left' || name === 'eye_Right'))
      patch = 'field-eye';
    else if (sport === 'basketball' && name === 'head') patch = 'court-eye';
    else return;
    const choice = patch === 'hair' ? hair : eye;
    let state = parts?.get(node);
    if (!state) {
      if (
        !choice &&
        patch !== 'scalp' &&
        patch !== 'field-eye' &&
        !(patch === 'field-face' && look.tone !== 3) &&
        !(patch === 'court-eye' && base !== look.tone)
      )
        return;
      state = colorMaterial(node, patch, face?.material.map);
      if (!parts) owned.set(group, (parts = new Map()));
      parts.set(node, state);
    }
    state.strength.value = choice ? 1 : 0;
    if (patch === 'field-face') {
      state.material.color.setScalar(footballToneScale(look.tone));
    } else if (patch === 'scalp') {
      state.color.setScalar(footballToneScale(look.tone));
    } else {
      state.color.set(
        patch === 'field-eye' && !choice
          ? '#594635'
          : (patch === 'hair' ? hairColors : eyeColors)[choice].swatch,
      );
      if (patch === 'court-eye') configureBasketballComplexion(state.material, base, look.tone);
    }
  });
}

export function releaseHeadColors(group: THREE.Group) {
  const parts = owned.get(group);
  if (!parts) return;
  for (const [mesh, state] of parts) {
    mesh.material = state.source;
    state.material.dispose();
  }
  owned.delete(group);
}
