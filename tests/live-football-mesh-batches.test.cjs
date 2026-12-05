const { test } = require('node:test');
const assert = require('node:assert/strict');

test('football mesh batches preserve morphable and rigid parts under an active build morph', async () => {
  const THREE = await import('three');
  const { prepareFootballBatches } = await import(
    '../components/dynasty/live/players/football-mesh-batches.ts'
  );
  const model = new THREE.Group();
  const bone = new THREE.Bone();
  model.add(bone);
  const skeleton = new THREE.Skeleton([bone]);
  const material = new THREE.MeshStandardMaterial();
  const original = [];

  for (let offset = 0; offset < 3; offset++) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([offset, 1, 0, offset + 1, 1, 0, offset, 2, 0], 3),
    );
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
    geometry.setAttribute(
      'skinWeight',
      new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
    geometry.setIndex([0, 1, 2]);
    if (offset < 2) {
      geometry.morphAttributes.position = [
        new THREE.Float32BufferAttribute([0, 0.2, 0, 0, 0.4, 0, 0, 0.6, 0], 3),
      ];
      geometry.morphTargetsRelative = true;
    }
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = `body-${offset}`;
    if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[0] = 0.85;
    mesh.bind(skeleton, new THREE.Matrix4());
    model.add(mesh);
    original.push(mesh);
  }
  prepareFootballBatches(model, true);
  const combined = model.children.find((mesh) => mesh.userData.footballBatchMembers);
  assert.ok(combined);
  assert.deepEqual(
    combined.userData.footballBatchMembers,
    original.map((mesh) => mesh.name),
  );
  assert.equal(combined.geometry.index.count, 9);
  bone.rotation.z = 0.3;
  model.updateMatrixWorld(true);
  for (const [part, mesh] of original.entries()) {
    for (let i = 0; i < 3; i++) {
      const expected = mesh.getVertexPosition(i, new THREE.Vector3());
      const actual = combined.getVertexPosition(part * 3 + i, new THREE.Vector3());
      assert.ok(expected.distanceTo(actual) < 1e-6);
    }
  }
});

test('the football uniform hides unbound hair and separates the number decal from the jersey', async () => {
  const THREE = await import('three');
  const { prepareFootballPlayerLayers } = await import(
    '../components/dynasty/live/players/football-mesh-batches.ts'
  );
  const model = new THREE.Group();
  const geometry = new THREE.PlaneGeometry();
  const part = (name, color = 0xffffff) => {
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ name, color }));
    model.add(mesh);
    return mesh;
  };
  const jersey = part('torso');
  const number = part('tN_Left');
  const placeholder = part('longhairhelmfringe');
  const coloredHair = part('longhairhelm', 0x3c281a);
  prepareFootballPlayerLayers(model);
  assert.equal(placeholder.visible, false);
  assert.equal(coloredHair.visible, true);
  assert.equal(jersey.geometry, geometry);
  const at = number.geometry.attributes.position.getZ(0);
  assert.ok(at > 0.001 && at < 0.002);
  assert.equal(jersey.geometry.attributes.position.getZ(0), 0);

  const body = part('torso');
  body.geometry = geometry.clone();
  body.geometry.morphTargetsRelative = true;
  body.geometry.morphAttributes.position = [0, 1, 2, 3].map(
    (value) => new THREE.Float32BufferAttribute(new Float32Array(12).fill(value), 3),
  );
  body.morphTargetDictionary = { morph_01: 0, morph_02: 1, morph_03: 2, morph_04: 3 };
  body.morphTargetInfluences = [0, 0, 0, 0.4];
  number.visible = false;
  prepareFootballPlayerLayers(model, true);
  assert.deepEqual(body.morphTargetDictionary, { morph_02: 0, morph_03: 1, morph_04: 2 });
  assert.deepEqual(body.morphTargetInfluences, [0, 0, 0.4]);
  assert.deepEqual(
    body.geometry.morphAttributes.position.map((attr) => attr.getX(0)),
    [1, 2, 3],
  );
});

test('a football rig can show its loading face without consuming the editable head mesh', async () => {
  const THREE = await import('three');
  const { attachFootballFace } = await import(
    '../components/dynasty/live/players/football-mesh-batches.ts'
  );
  const body = new THREE.Group();
  const head = new THREE.Group();
  const joint = new THREE.Bone();
  joint.name = 'football_player_neckhi';
  body.add(joint);
  const skin = new THREE.Skeleton([joint]);
  const geometry = new THREE.PlaneGeometry();
  const count = geometry.attributes.position.count;
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weights[i * 4] = 1;
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4),
  );
  const torso = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ name: 'torso' }));
  torso.bind(skin);
  body.add(torso);
  const sculpt = geometry.clone();
  const target = sculpt.attributes.position.clone();
  sculpt.morphAttributes.position = [target];
  const face = new THREE.SkinnedMesh(sculpt, new THREE.MeshStandardMaterial({ name: 'face' }));
  face.bind(skin);
  head.add(face);

  attachFootballFace(body, head);
  const fallback = body.getObjectByName('football-face-face');
  assert.equal(face.parent, head);
  assert.equal(face.geometry.morphAttributes.position[0], target);
  assert.equal(fallback.skeleton, torso.skeleton);
  assert.deepEqual(fallback.geometry.morphAttributes, {});
  assert.equal(fallback.geometry.attributes.position, face.geometry.attributes.position);
});
