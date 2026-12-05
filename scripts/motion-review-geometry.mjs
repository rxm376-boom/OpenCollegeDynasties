import { Matrix4, Vector3 } from 'three';
import { makeRig, landmarks, readGlb } from './asset-motion-inventory.mjs';

const row = (accessor, index) =>
  accessor.data.subarray(index * accessor.dims, (index + 1) * accessor.dims);
const axes = ['left', 'right'];

export function openReviewModel(sport, role, file) {
  const glb = readGlb(file);
  const rig = makeRig(glb.doc);
  const points = landmarks(sport, role, rig).points;
  if (sport === 'football' && role === 'player') {
    points.leftHip = rig.byName.get('football_player_lhip');
    points.rightHip = rig.byName.get('football_player_rhip');
  }
  const inverse = glb.doc.skins.map((skin) => {
    const matrices = glb.accessor(skin.inverseBindMatrices);
    return skin.joints.map((index, i) => ({
      node: rig.nodes[index],
      bind: new Matrix4().fromArray(row(matrices, i)),
    }));
  });
  const tagged = [];
  for (const node of glb.doc.nodes) {
    if (node.mesh === undefined || node.skin === undefined || node.extras?.defaultVisible === false)
      continue;
    const mesh = glb.doc.meshes[node.mesh];
    for (const primitive of mesh.primitives) {
      const { attributes } = primitive;
      if (attributes.JOINTS_0 === undefined || attributes.WEIGHTS_0 === undefined) continue;
      const position = glb.accessor(attributes.POSITION);
      const joints = glb.accessor(attributes.JOINTS_0);
      const weights = glb.accessor(attributes.WEIGHTS_0);
      const morphs = new Map(
        (mesh.extras?.targetNames ?? []).flatMap((name, i) => {
          const target = primitive.targets?.[i]?.POSITION;
          return target === undefined ? [] : [[name, glb.accessor(target)]];
        }),
      );
      const material = glb.doc.materials?.[primitive.material]?.name ?? '';
      const isShoe = /shoe|^bsho$/i.test(material + (material ? '' : (mesh.name ?? '')));
      for (let i = 0; i < position.count; i++) {
        const skin = inverse[node.skin];
        const influences = [...row(weights, i)].flatMap((weight, j) =>
          weight > 0.025 ? [{ weight, ...skin[row(joints, i)[j]] }] : [],
        );
        if (!influences.length) continue;
        const joint = influences.reduce((a, b) => (a.weight >= b.weight ? a : b)).node.name;
        const soleSide = /(?:_l(?:ankle|ball|toe|foot)|_L(?:Foot|Toes?|ToeBase))/.test(joint)
          ? 'left'
          : /(?:_r(?:ankle|ball|toe|foot)|_R(?:Foot|Toes?|ToeBase))/.test(joint)
            ? 'right'
            : null;
        const area = /torso|hips|^buni$/i.test(material)
          ? 'uniform'
          : /up_torso|collarbone|spine|chest|_Hips$|_main$|clavicle/i.test(joint)
            ? 'body'
            : null;
        if (!soleSide && !area) continue;
        tagged.push({
          point: new Vector3().fromArray(row(position, i)),
          influences,
          isShoe,
          soleSide,
          area,
          morphs,
          vertexIndex: i,
        });
      }
    }
  }

  const local = new Vector3();
  const transforming = new Vector3();
  function skinVertex(vertex, out, morph) {
    local.copy(vertex.point);
    const adjustment = vertex.morphs.get(morph);
    if (adjustment) local.add(transforming.fromArray(row(adjustment, vertex.vertexIndex)));
    out.setScalar(0);
    let sum = 0;
    for (const influence of vertex.influences) {
      transforming
        .copy(local)
        .applyMatrix4(influence.bind)
        .applyMatrix4(influence.node.matrixWorld);
      out.addScaledVector(transforming, influence.weight);
      sum += influence.weight;
    }
    return out.multiplyScalar(1 / sum);
  }

  const sole = Object.fromEntries(
    axes.map((side) => {
      const available = tagged.filter((v) => v.soleSide === side);
      const shoe = available.filter((v) => v.isShoe);
      const vertices = (shoe.length ? shoe : available)
        .map((v) => ({
          vertex: v,
          rest: skinVertex(v, new Vector3()),
        }))
        .sort((a, b) => a.rest.y - b.rest.y);
      const candidates = vertices.length
        ? vertices.filter((v) => v.rest.y < vertices[0].rest.y + 0.045)
        : [];
      // Keep samples distributed between heel, center and toe so rocking the foot stays measurable.
      const sample = [...candidates.sort((a, b) => a.rest.z - b.rest.z)];
      const count = Math.min(sample.length, 14);
      const selected = Array.from(
        { length: count },
        (_, i) => sample[Math.round((i * (sample.length - 1)) / Math.max(1, count - 1))].vertex,
      );
      return [side, selected];
    }),
  );

  const scratch = new Vector3();
  function foot(side, morph) {
    const selected = sole[side];
    if (!selected.length) return points[side + 'Foot'].getWorldPosition(new Vector3());
    const positions = selected.map((vertex) => skinVertex(vertex, new Vector3(), morph));
    const lowest = Math.min(...positions.map((p) => p.y));
    const contact = positions.filter((p) => p.y <= lowest + 0.018);
    return contact
      .reduce((center, point) => center.add(point), new Vector3())
      .multiplyScalar(1 / contact.length)
      .setY(lowest);
  }

  function chestWidth(morph) {
    const hips = points.pelvis.getWorldPosition(new Vector3());
    const left = points.leftShoulder.getWorldPosition(new Vector3());
    const right = points.rightShoulder.getWorldPosition(new Vector3());
    const lateral = right.clone().sub(left).setY(0).normalize();
    const shoulderHeight = (left.y + right.y) / 2;
    const minY = hips.y + (shoulderHeight - hips.y) * 0.52;
    const maxY = shoulderHeight + 0.05;
    let min = Infinity;
    let max = -Infinity;
    for (const vertex of tagged.filter((v) => v.area)) {
      const point = skinVertex(vertex, scratch, morph);
      if (point.y < minY || point.y > maxY) continue;
      const x = point.dot(lateral);
      min = Math.min(min, x);
      max = Math.max(max, x);
    }
    return Number.isFinite(min) ? max - min : null;
  }

  return {
    ...rig,
    points,
    foot,
    chestWidth,
    soleSamples: Object.fromEntries(axes.map((side) => [side, sole[side].length])),
    morphNames: [...new Set(tagged.flatMap((vertex) => [...vertex.morphs.keys()]))],
  };
}
