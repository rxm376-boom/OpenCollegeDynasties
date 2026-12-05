import { ShaderChunk, SkinnedMesh, type Material, type Object3D } from 'three';

export type SkinningInfluences = 2 | 3 | 4;

export const footballSkinningInfluences: SkinningInfluences = 2;
export const basketballSkinningInfluences: SkinningInfluences = 3;

/** Check the packed slots once per loaded rig, including any merged meshes. */
export function safeSkinningInfluences(
  model: Object3D,
  preferred: SkinningInfluences,
): SkinningInfluences {
  let required = preferred;
  model.traverse((node) => {
    if (required === 4 || !(node instanceof SkinnedMesh)) return;
    const weights = node.geometry.getAttribute('skinWeight');
    if (!weights || weights.itemSize !== 4) {
      required = 4;
      return;
    }
    for (let i = 0; i < weights.count; i++) {
      if (weights.getW(i) !== 0) {
        required = 4;
        break;
      }
      if (required === 2 && weights.getZ(i) !== 0) required = 3;
    }
  });
  return required;
}

const chunks = ['skinbase_vertex', 'skinnormal_vertex', 'skinning_vertex'] as const;
const shortened = (unused: RegExp) =>
  chunks.map((name) => ({
    include: '#include <' + name + '>',
    source: ShaderChunk[name]
      .split('\n')
      .filter((line) => !unused.test(line))
      .join('\n'),
  }));
const skinningChunks = {
  2: shortened(/\bboneMat[ZW]\b/),
  3: shortened(/\bboneMatW\b/),
};

export function limitMaterialSkinning(material: Material, influences: SkinningInfluences) {
  if (influences === 4) return;
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    for (const { include, source } of skinningChunks[influences])
      shader.vertexShader = shader.vertexShader.replace(include, source);
  };
  material.customProgramCacheKey = () => cacheKey + '|skin-' + influences;
}

export function limitModelSkinning(model: Object3D, influences: SkinningInfluences) {
  if (influences === 4) return;
  const materials = new Set<Material>();
  model.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material])
      materials.add(material);
  });
  for (const material of materials) limitMaterialSkinning(material, influences);
}
