import * as THREE from 'three';
import type { AppearanceSport } from '../../../../lib/dynasty/player-appearance';

// Map a haircut in rest space between the shipped rigs. The eye spacing, crown height,
// and back of the scalp anchor all styles, including ponytails, to the same skull.
const courtToField = new THREE.Matrix4().makeScale(1 / 2.95, 1 / 3.08, 1 / 3);
courtToField.setPosition(0, 1.97 - 6.425 / 3.08, -0.007);
const fieldToCourt = courtToField.clone().invert();
export function fitHairGeometry(
  geometry: THREE.BufferGeometry,
  source: string,
  target: AppearanceSport,
) {
  if (source !== target) geometry.applyMatrix4(target === 'football' ? courtToField : fieldToCourt);
  return geometry;
}

/** GLB hair meshes duplicate vertices at UV seams. Share their normals so a continuous
 * curl or crown keeps its lighting through each atlas seam. Positions and UVs stay intact. */
export function smoothHairNormals(geometry: THREE.BufferGeometry) {
  const points = geometry.getAttribute('position');
  const indices = geometry.getIndex();
  const authored = geometry.getAttribute('normal');
  if (!indices || !authored) return;
  // The court hairstyles came from two-sided strips. Alternate triangles in
  // several cuts have their winding reversed relative to the authored normals.
  // Correct the winding before averaging or the crown develops dark triangles.
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const normal = new THREE.Vector3(),
    ref = new THREE.Vector3();
  for (let i = 0; i < indices.count; i += 3) {
    const first = indices.getX(i),
      second = indices.getX(i + 1),
      third = indices.getX(i + 2);
    a.fromBufferAttribute(points, first);
    b.fromBufferAttribute(points, second).sub(a);
    c.fromBufferAttribute(points, third).sub(a);
    normal
      .fromBufferAttribute(authored, first)
      .add(ref.fromBufferAttribute(authored, second))
      .add(ref.fromBufferAttribute(authored, third));
    if (b.cross(c).dot(normal) < 0) {
      indices.setX(i + 1, third);
      indices.setX(i + 2, second);
    }
  }
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const groups = new Map<string, THREE.Vector3>();
  const keys: string[] = [];
  const n = new THREE.Vector3();
  for (let i = 0; i < points.count; i++) {
    const key = [points.getX(i), points.getY(i), points.getZ(i)]
      .map((v) => Math.round(v * 100000))
      .join('/');
    keys.push(key);
    let sum = groups.get(key);
    if (!sum) groups.set(key, (sum = new THREE.Vector3()));
    sum.add(n.fromBufferAttribute(normals, i));
  }
  for (const sum of groups.values()) sum.normalize();
  keys.forEach((key, i) => {
    const normal = groups.get(key)!;
    normals.setXYZ(i, normal.x, normal.y, normal.z);
  });
}
