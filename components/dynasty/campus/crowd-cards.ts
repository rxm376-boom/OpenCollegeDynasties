import * as THREE from 'three';
import { rng } from './textures';

const ATLAS_GRID = 4;
const FAN_COUNT = 12;
const FAN_ATLAS = '/assets/crowd/basketball-fans.webp';

/** A static batch of two-triangle spectators sharing the same cutout atlas. */
function sectionGeometry(fans: readonly { matrix: THREE.Matrix4 }[], random: () => number) {
  const positions = new Float32Array(fans.length * 12);
  const uvs = new Float32Array(fans.length * 8);
  const vertexCount = fans.length * 4;
  const indices =
    vertexCount > 65536 ? new Uint32Array(fans.length * 6) : new Uint16Array(fans.length * 6);
  const corners = [
    new THREE.Vector3(-0.29, 0.14, 0.04),
    new THREE.Vector3(0.29, 0.14, 0.04),
    new THREE.Vector3(-0.29, 1.28, 0.04),
    new THREE.Vector3(0.29, 1.28, 0.04),
  ];
  const point = new THREE.Vector3();
  const cell = 1 / ATLAS_GRID;
  fans.forEach(({ matrix }, i) => {
    const variant = Math.floor(random() * FAN_COUNT);
    const u = (variant % ATLAS_GRID) * cell;
    const v = (ATLAS_GRID - 1 - Math.floor(variant / ATLAS_GRID)) * cell;
    for (let j = 0; j < corners.length; j++) {
      point
        .copy(corners[j])
        .applyMatrix4(matrix)
        .toArray(positions, i * 12 + j * 3);
    }
    uvs.set([u, v, u + cell, v, u, v + cell, u + cell, v + cell], i * 8);
    const first = i * 4;
    indices.set([first, first + 1, first + 2, first + 2, first + 1, first + 3], i * 6);
  });
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(positions, 3))
    .setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    .setIndex(new THREE.BufferAttribute(indices, 1));
}

export function buildCrowdCards(sections: readonly (readonly { matrix: THREE.Matrix4 }[])[]) {
  const group = new THREE.Group();
  group.name = 'arena-spectators';
  const filled = sections.filter((fans) => fans.length > 0);
  if (!filled.length) return group;

  const random = rng(71);
  const map = new THREE.TextureLoader().load(
    FAN_ATLAS,
    () => {
      for (const batch of group.children) batch.visible = true;
    },
    undefined,
    (error) => console.error('Could not load the basketball crowd atlas', error),
  );
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.4 });
  for (const fans of filled) {
    const batch = new THREE.Mesh(sectionGeometry(fans, random), material);
    batch.visible = false;
    group.add(batch);
  }
  return group;
}
