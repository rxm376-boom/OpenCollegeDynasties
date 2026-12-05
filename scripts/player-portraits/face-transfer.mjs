// Rebuild the small set of identity shapes missing from one of the two authoring meshes.
// Each transfer uses its own measured bind-space landmarks. Projecting onto the opposite
// cheek or a nearby lip/eye is prevented by the part filter, distance cutoff and local frame.
import { writeFileSync } from 'node:fs';
import { readGlb } from '../asset-motion-inventory.mjs';
import { FACE_FEATURES } from '../../lib/dynasty/face-features.mjs';
import { faceTargets } from '../../lib/dynasty/face-targets.mjs';

const assets = new URL('../../public/assets/players/', import.meta.url);
function readParts(file, accept) {
  const { doc, accessor } = readGlb(new URL(file, assets));
  const result = {};
  for (const mesh of doc.meshes) {
    for (const part of mesh.primitives) {
      const name = doc.materials[part.material].name;
      if (accept.includes(name))
        result[name] = {
          points: accessor(part.attributes.POSITION).data,
          targets: part.targets?.map((t) => accessor(t.POSITION).data) ?? [],
        };
    }
  }
  return result;
}
const heads = {
  football: {
    ...readParts('football/models/face.glb', ['face', 'lashes', 'eye_Right', 'eye_Left']),
    ...readParts('football/hair/hair-01.glb', ['ScalpMat']),
  },
  basketball: readParts('basketball/models/player-high.glb', ['head']),
};
// Same landmarks on the two actors. The three scales align local width, height and depth.
const regions = {
  Eyes: [
    [0.0385, 1.845, 0.125],
    [0.113, 6.044, 0.366],
    [2.96, 2.96, 3.1],
  ],
  Brows: [
    [0.034, 1.864, 0.14],
    [0.1, 6.11, 0.4],
    [2.99, 3.2, 3],
  ],
  Nose: [
    [0, 1.8056, 0.1655],
    [0, 5.929, 0.4969],
    [3.1, 2.82, 3.3],
  ],
  Mouth: [
    [0, 1.762, 0.15],
    [0, 5.802, 0.446],
    [3.25, 3.15, 3.5],
  ],
  Cheeks: [
    [0.056, 1.8, 0.12],
    [0.18, 5.926, 0.352],
    [3.0, 2.86, 3.0],
  ],
  'Jaw & chin': [
    [0, 1.722, 0.15],
    [0, 5.652, 0.395],
    [3.24, 3.04, 3.1],
  ],
  Ears: [
    [0.095, 1.818, 0.008],
    [0.27, 5.98, 0.007],
    [2.86, 3.15, 2.9],
  ],
};
// The four field eye surfaces must follow one another. The external ear surface belongs
// to the scalp mesh, which has identical topology in each of the field hairstyles.
function acceptsFeature(football, group, surface) {
  if (!football) return true;
  if (group === 'Ears') return surface === 'ScalpMat';
  if (surface === 'ScalpMat') return false;
  return surface === 'face' || group === 'Eyes';
}

// Sample several nearby vertices so a different triangle layout cannot introduce a step.
// Fade to zero where the source has no nearby surface instead of dragging the scalp or neck.
function sampleNeighborhood(points, local, radius) {
  const nearest = [];
  for (let i = 0; i < points.length; i += 3) {
    if (points[i] < -0.00001) continue;
    const distance2 =
      (points[i] - local[0]) ** 2 +
      (points[i + 1] - local[1]) ** 2 +
      (points[i + 2] - local[2]) ** 2;
    if (distance2 < radius ** 2) nearest.push({ offset: i, distance2 });
  }
  const selected = nearest.sort((a, b) => a.distance2 - b.distance2).slice(0, 6);
  if (!selected.length) return undefined;
  const weights = selected.map(({ distance2 }) => 1 / (distance2 + 0.0000001) ** 1.5);
  const total = weights.reduce((a, b) => a + b);
  return {
    neighbors: selected.map(({ offset }, i) => ({ offset, weight: weights[i] / total })),
    falloff: Math.min(1, 2 * (1 - Math.sqrt(selected[0].distance2) / radius)),
  };
}

function transferFeature({ part, points, targets, football, group, key }) {
  const [fieldLandmark, courtLandmark, scale] = regions[group];
  const from = football ? fieldLandmark : courtLandmark;
  const to = football ? courtLandmark : fieldLandmark;
  const units = scale.map((n) => (football ? n : 1 / n));
  const donor = football ? 'basketball' : 'football';
  const endpoints = faceTargets[donor][key].map((n) => ({
    values: targets[Math.abs(n) + (football ? 1 : -1)],
    sign: Math.sign(n),
  }));
  const fields = [[], []];
  const precision = football ? 100000 : 30000;
  for (let i = 0; i < part.points.length / 3; i++) {
    const position = Array.from(part.points.subarray(i * 3, i * 3 + 3));
    const side = Math.sign(position[0]) || 1;
    // The detached inner-mouth strips sit behind the lips. Bind them to the lip at the
    // same width and height instead of projecting onto the cheek behind it.
    if (football && group === 'Mouth' && i >= 182 && i <= 197)
      position[2] = Math.max(position[2], 0.141);
    const local = position.map(
      (v, k) => ((k === 0 ? Math.abs(v) : v) - from[k]) * units[k] + to[k],
    );
    const sample = sampleNeighborhood(points, local, football ? 0.09 : 0.031);
    if (!sample) continue;
    for (const [dir, { values, sign }] of endpoints.entries()) {
      const displacement = [0, 0, 0];
      for (const { offset, weight } of sample.neighbors) {
        for (let axis = 0; axis < 3; axis++) displacement[axis] += values[offset + axis] * weight;
      }
      const quantized = displacement.map((v, k) =>
        Math.round(((precision * sample.falloff * sign * v) / units[k]) * (k === 0 ? side : 1)),
      );
      if (position[0] === 0) quantized[0] = 0;
      if (quantized.some((n) => Math.abs(n) >= 3)) fields[dir].push(i, ...quantized);
    }
  }
  return fields;
}

const output = {};
for (const sport of ['football', 'basketball']) {
  const football = sport === 'football';
  const donor = football ? heads.basketball.head : heads.football.face;
  for (const { key, group } of FACE_FEATURES) {
    if (faceTargets[sport][key]) continue;
    for (const [surface, part] of Object.entries(heads[sport])) {
      if (!acceptsFeature(football, group, surface)) continue;
      const fields = transferFeature({ part, ...donor, football, group, key });
      if (!fields.some((f) => f.length)) continue;
      output[sport] ??= {};
      output[sport][surface] ??= {};
      output[sport][surface][key] = fields;
    }
  }
}
writeFileSync(
  new URL('../../components/dynasty/live/players/transferred-face-shapes.json', import.meta.url),
  JSON.stringify(output) + '\n',
);
