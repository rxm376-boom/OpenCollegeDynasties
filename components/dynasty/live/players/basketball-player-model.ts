import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { prepareBasketballMorphs } from './basketball-morphs';
export {
  basketballAppearance,
  basketballHairStyles,
} from '../../../../lib/dynasty/player-appearance';

type Part = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

export const leanShape = 'appearance_player_leanB_0';
export const thickShape = 'appearance_player_thickB_0';
const liveShapes = new Set([leanShape, thickShape]);

/** Preserve all visible surfaces and live morphs while merging identical material draws. */
export function prepareBasketballSkin(model: THREE.Object3D) {
  const groups = new Map<string, Part[]>();
  const authoredHeads = new THREE.Group();
  model.traverseVisible((object) => {
    if (
      !(object instanceof THREE.SkinnedMesh) ||
      !(object.material instanceof THREE.MeshStandardMaterial)
    )
      return;
    const part = object as Part;
    const { material } = part;
    const authored = prepareBasketballMorphs(part, liveShapes);
    if (authored) authoredHeads.add(authored);
    // The current skin's materials use the same opaque PBR setup per name and map.
    const key = JSON.stringify([
      material.name,
      material.map?.id,
      material.normalMap?.id,
      material.side,
      material.color.getHex(),
      material.roughness,
      material.metalness,
      material.transparent,
      material.alphaTest,
      Object.keys(part.geometry.attributes).sort(),
      part.morphTargetDictionary,
      part.morphTargetInfluences,
      part.bindMatrix.elements,
      part.skeleton.uuid,
    ]);
    const group = groups.get(key);
    if (group) group.push(part);
    else groups.set(key, [part]);
  });

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [first, ...rest] = group;
    // Attached meshes share a bind space. Keep the original if an asset introduces a local pose.
    first.updateWorldMatrix(true, false);
    if (
      rest.some((part) => {
        part.updateWorldMatrix(true, false);
        return !part.matrixWorld.equals(first.matrixWorld);
      })
    )
      continue;
    const geometry = mergeGeometries(group.map((part) => part.geometry));
    if (!geometry) continue;
    geometry.morphTargetsRelative = first.geometry.morphTargetsRelative;
    first.geometry.dispose();
    first.geometry = geometry;
    for (const part of rest) {
      part.geometry.dispose();
      part.removeFromParent();
    }
  }
  return authoredHeads;
}
