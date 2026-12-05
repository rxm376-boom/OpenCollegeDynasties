import * as THREE from 'three';
import { faceTargets } from '../../../../lib/dynasty/face-targets.mjs';
import transferred from './transferred-face-shapes.json' with { type: 'json' };

type Sport = 'football' | 'basketball';
type SparseFields = Record<string, Record<string, Record<string, number[][]>>>;
const borrowed: SparseFields = transferred;
const targets: Record<Sport, Record<string, number[]>> = faceTargets;
const smoothRestNormals = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();

function geometricNormals(original: THREE.BufferGeometry) {
  let normals = smoothRestNormals.get(original);
  if (!normals) {
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', original.getAttribute('position'));
    mesh.setIndex(original.index);
    mesh.computeVertexNormals();
    normals = mesh.getAttribute('normal') as THREE.BufferAttribute;
    smoothRestNormals.set(original, normals);
  }
  return normals;
}

/** Apply independent identity offsets in the original bind space. UVs, the original profile,
 * and all shared buffers remain untouched, even when two athletes use the same base face. */
export function sculptFace(
  sport: Sport,
  surface: string,
  source: THREE.BufferGeometry,
  original: THREE.BufferGeometry,
  output: THREE.BufferGeometry,
  features: Readonly<Record<string, number>>,
) {
  const base = original.getAttribute('position');
  const position = output.getAttribute('position');
  const delta = new Float32Array(base.count * 3);
  const football = sport === 'football';
  for (const [key, percent] of Object.entries(features)) {
    if (!Number.isFinite(percent) || !percent) continue;
    const dir = percent > 0 ? 1 : 0;
    const amount = Math.min(100, Math.abs(percent)) / 100;
    const native = targets[sport][key]?.[dir];
    if (native) {
      const slot = Math.abs(native) + (football ? -1 : 1);
      const target = source.morphAttributes.position?.[slot];
      if (!target || surface === 'ScalpMat') continue;
      const weight = amount * Math.sign(native);
      for (let i = 0; i < base.count; i++) {
        delta[i * 3] += target.getX(i) * weight;
        delta[i * 3 + 1] += target.getY(i) * weight;
        delta[i * 3 + 2] += target.getZ(i) * weight;
      }
    } else {
      const field = borrowed[sport]?.[surface]?.[key]?.[dir];
      if (!field) continue;
      const scale = amount / (football ? 100000 : 30000);
      for (let i = 0; i < field.length; i += 4) {
        const at = field[i] * 3;
        delta[at] += field[i + 1] * scale;
        delta[at + 1] += field[i + 2] * scale;
        delta[at + 2] += field[i + 3] * scale;
      }
    }
  }

  // Cap combined travel (roughly 2 cm), so simultaneous extremes cannot tear adjacent features.
  const maxTravel = football ? 0.02 : 0.067;
  for (let i = 0; i < base.count; i++) {
    const x = delta[i * 3],
      y = delta[i * 3 + 1],
      z = delta[i * 3 + 2];
    const distance = Math.hypot(x, y, z);
    const scale = distance > maxTravel ? maxTravel / distance : 1;
    position.setXYZ(
      i,
      base.getX(i) + x * scale,
      base.getY(i) + y * scale,
      base.getZ(i) + z * scale,
    );
  }
  position.needsUpdate = true;
  const authored = original.getAttribute('normal');
  output.computeVertexNormals();
  if (authored) {
    // Preserve authored shading across split UV seams. Only the change in the surface normal
    // should affect lighting; untouched areas retain their original per-vertex normal.
    const rest = geometricNormals(original);
    const normal = output.getAttribute('normal');
    const point = new THREE.Vector3();
    for (let i = 0; i < normal.count; i++) {
      point
        .set(
          authored.getX(i) + normal.getX(i) - rest.getX(i),
          authored.getY(i) + normal.getY(i) - rest.getY(i),
          authored.getZ(i) + normal.getZ(i) - rest.getZ(i),
        )
        .normalize();
      normal.setXYZ(i, point.x, point.y, point.z);
    }
    normal.needsUpdate = true;
  }
  output.computeBoundingSphere();
  if (output.boundingBox) output.computeBoundingBox();
}
