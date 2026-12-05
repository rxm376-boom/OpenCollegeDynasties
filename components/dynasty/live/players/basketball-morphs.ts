import * as THREE from 'three';

/** Keep the complete court head in CPU memory while the body and temporary face upload
 * only their game-time shapes. The two layouts share base vertex data and textures. */
export function prepareBasketballMorphs(
  part: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>,
  liveShapes: ReadonlySet<string>,
) {
  const dictionary = part.morphTargetDictionary;
  const weights = part.morphTargetInfluences;
  if (!dictionary || !weights) return;
  let head: THREE.Mesh | undefined;
  if (part.material.name === 'head') {
    const authored = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(part.geometry.attributes))
      authored.setAttribute(name, attribute);
    authored.setIndex(part.geometry.index);
    authored.morphTargetsRelative = part.geometry.morphTargetsRelative;
    authored.morphAttributes = { ...part.geometry.morphAttributes };
    // This lookup source never enters a rendered scene. Its attributes and material are
    // borrowed, and each finished head owns the GPU geometry it actually draws.
    head = new THREE.Mesh(authored, part.material);
    head.morphTargetDictionary = { ...dictionary };
    head.morphTargetInfluences = [...weights];
  }

  const keep = Object.entries(dictionary).filter(
    ([name, index]) => weights[index] || liveShapes.has(name),
  );
  for (const [name, targets] of Object.entries(part.geometry.morphAttributes)) {
    if (targets)
      part.geometry.morphAttributes[name as keyof THREE.BufferGeometry['morphAttributes']] =
        keep.map(([, index]) => targets[index]);
  }
  part.morphTargetDictionary = Object.fromEntries(keep.map(([name], index) => [name, index]));
  part.morphTargetInfluences = keep.map(([, index]) => weights[index]);
  return head;
}
