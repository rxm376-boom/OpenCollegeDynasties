const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
let THREE, fitHairGeometry, readGlb, hairstyles;
before(async () => {
  THREE = await import('three');
  ({ fitHairGeometry } = await import('../components/dynasty/live/players/hair-fit.ts'));
  ({ readGlb } = await import('../scripts/asset-motion-inventory.mjs'));
  ({ hairstyles } = await import('../lib/dynasty/hair-appearance.mjs'));
});

function surface(sport, file, match) {
  const { doc, accessor } = readGlb(path.resolve('public/assets/players', sport, file));
  const part = doc.meshes
    .flatMap((mesh) => mesh.primitives)
    .find((p) => match(doc.materials[p.material].name));
  assert.ok(part, file);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(accessor(part.attributes.POSITION).data, 3),
  );
  geometry.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(accessor(part.attributes.TEXCOORD_0).data, 2),
  );
  return geometry;
}

test('hair transfers align the crown and both eye sockets measured from the shipped heads', () => {
  const court = surface('basketball', 'models/player-high.glb', (name) => name === 'head');
  const scalp = surface('football', 'hair/hair-01.glb', (name) => name === 'ScalpMat');
  fitHairGeometry(court, 'basketball', 'football');
  court.computeBoundingBox();
  scalp.computeBoundingBox();
  assert.ok(Math.abs(court.boundingBox.max.y - scalp.boundingBox.max.y) < 0.003);

  for (const [name, side] of [
    ['eye_Left', 1],
    ['eye_Right', -1],
  ]) {
    const field = surface('football', 'models/face.glb', (material) => material === name);
    function center(geometry, include) {
      const positions = geometry.attributes.position,
        uv = geometry.attributes.uv;
      const result = new THREE.Vector3();
      let count = 0;
      for (let i = 0; i < positions.count; i++) {
        if (!include(positions.getX(i), uv.getX(i), uv.getY(i))) continue;
        result.x += positions.getX(i);
        result.y += positions.getY(i);
        result.z += positions.getZ(i);
        count++;
      }
      assert.ok(count > 0, 'eye shell exists');
      return result.multiplyScalar(1 / count);
    }
    // Basketball shares an atlas between both eyes and the skin. The separated eye UV
    // islands are in the lower left of the face plate; football has separate eye shells.
    const fieldEye = center(field, () => true);
    const courtEye = center(
      court,
      (x, u, v) =>
        x * side > 0 &&
        Math.min(Math.hypot(u - 0.074, v - 0.959), Math.hypot(u - 0.222, v - 0.959)) < 0.046,
    );
    assert.ok(Math.abs(courtEye.x - fieldEye.x) < 0.005, 'eye spacing stays aligned');
    assert.ok(Math.abs(courtEye.y - fieldEye.y) < 0.005, 'eye heights stay aligned');
    assert.ok(Math.abs(courtEye.z - fieldEye.z) < 0.015, 'forehead and eye depth stay aligned');
  }
});

test('every transferred hairstyle fits its destination head and round-trips its vertices', () => {
  const styles = hairstyles('football').filter((s) => s.model);
  for (const style of styles) {
    const field = style.sport === 'football';
    const target = field ? 'basketball' : 'football';
    const file =
      (field ? 'hair/' : 'models/') + 'hair-' + String(style.model).padStart(2, '0') + '.glb';
    const source = surface(style.sport, file, (name) => name !== 'ScalpMat');
    const position = source.attributes.position.array.slice();
    fitHairGeometry(source, style.sport, style.sport);
    assert.deepEqual(source.attributes.position.array, position);
    fitHairGeometry(source, style.sport, target);
    source.computeBoundingBox();
    const { min, max } = source.boundingBox;
    const top = max.y,
      width = max.x - min.x,
      depth = max.z - min.z;
    const limits = field ? [6.4, 6.62, 0.5, 1.0, 0.63, 1.05] : [1.96, 2.05, 0.16, 0.34, 0.18, 0.34];
    const [topMin, topMax, widthMin, widthMax, depthMin, depthMax] = limits;
    assert.ok(
      top >= topMin &&
        top <= topMax &&
        width >= widthMin &&
        width <= widthMax &&
        depth >= depthMin &&
        depth <= depthMax,
      style.label + ' must fit the destination head',
    );
    fitHairGeometry(source, target, style.sport);
    for (let i = 0; i < position.length; i++)
      assert.ok(
        Math.abs(source.attributes.position.array[i] - position[i]) < 1e-6,
        style.label + ' round-trip',
      );
  }
});
