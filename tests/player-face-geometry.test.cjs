const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

let features, nativeTargets, sculptFace, THREE;
const rigs = { football: {}, basketball: {} };

// Use the real vertex positions, attached surfaces and all authored morph channels. The tests
// are independent of WebGL, lighting, face textures and the editor's camera angle.
before(async () => {
  THREE = await import('three');
  ({ FACE_FEATURES: features } = await import('../lib/dynasty/face-features.mjs'));
  ({ faceTargets: nativeTargets } = await import('../lib/dynasty/face-targets.mjs'));
  ({ sculptFace } = await import('../components/dynasty/live/players/face-sculpt.ts'));
  const { readGlb } = await import('../scripts/asset-motion-inventory.mjs');
  function load(sport, file, materials) {
    const { doc, accessor } = readGlb(path.resolve('public/assets/players', sport, file));
    const attribute = (index) => {
      const { data, dims } = accessor(index);
      return new THREE.Float32BufferAttribute(data, dims);
    };
    for (const m of doc.meshes)
      for (const p of m.primitives) {
        const name = doc.materials[p.material].name;
        if (!materials.includes(name)) continue;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', attribute(p.attributes.POSITION));
        geometry.setAttribute('normal', attribute(p.attributes.NORMAL));
        geometry.setAttribute('uv', attribute(p.attributes.TEXCOORD_0));
        geometry.setIndex(Array.from(accessor(p.indices).data));
        geometry.morphTargetsRelative = true;
        for (const [channel, key] of [
          ['position', 'POSITION'],
          ['normal', 'NORMAL'],
        ]) {
          if (p.targets?.some((t) => t[key] !== undefined))
            geometry.morphAttributes[channel] = p.targets.map((t) =>
              t[key] !== undefined
                ? attribute(t[key])
                : new THREE.Float32BufferAttribute(
                    new Float32Array(geometry.attributes.position.count * 3),
                    3,
                  ),
            );
        }
        for (let i = 0; i < (p.targets?.length ?? 0); i++) {
          geometry.morphAttributes.position[i].name = m.extras?.targetNames?.[i] ?? '';
        }
        const original = geometry.clone();
        original.morphAttributes = {};
        rigs[sport][name] = { sport, name, geometry, original };
      }
  }
  load('football', 'models/face.glb', ['face', 'eye_Left', 'eye_Right', 'lashes']);
  load('football', 'hair/hair-01.glb', ['ScalpMat']);
  load('basketball', 'models/player-high.glb', ['head']);
});

function sculpt(part, values, fallback = false) {
  const source = fallback ? part.original : part.geometry;
  const output = part.original.clone();
  sculptFace(part.sport, part.name, source, part.original, output, values);
  return output.attributes.position.array;
}

// Box bounds in each shipped rig's rest frame, measured from the face, lips, ear shell and eye sockets.
// X is distance from center, Y is height, Z points out through the nose.
const regions = {
  football: {
    Eyes: [0.014, 0.076, 1.826, 1.86, 0.09, 0.151],
    Brows: [0.009, 0.077, 1.849, 1.883, 0.081, 0.161],
    Nose: [0, 0.041, 1.776, 1.854, 0.106, 0.175],
    Mouth: [0, 0.05, 1.74, 1.782, 0.097, 0.162],
    Cheeks: [0.03, 0.09, 1.765, 1.838, 0.059, 0.147],
    'Jaw & chin': [0, 0.089, 1.697, 1.779, 0.002, 0.158],
    Ears: [0.067, 0.11, 1.765, 1.879, -0.079, 0.072],
  },
  basketball: {
    Eyes: [0.044, 0.217, 5.998, 6.099, 0.255, 0.451],
    Brows: [0.032, 0.243, 6.062, 6.163, 0.232, 0.465],
    Nose: [0, 0.142, 5.85, 6.083, 0.319, 0.51],
    Mouth: [0, 0.177, 5.733, 5.88, 0.245, 0.488],
    Cheeks: [0.086, 0.278, 5.805, 6.037, 0.12, 0.457],
    'Jaw & chin': [0, 0.263, 5.535, 5.875, 0.02, 0.452],
    Ears: [0.211, 0.316, 5.862, 6.164, -0.134, 0.144],
  },
};

function displacement(before, after, i) {
  const a = 3 * i;
  return [after[a] - before[a], after[a + 1] - before[a + 1], after[a + 2] - before[a + 2]];
}

for (const sport of ['football', 'basketball']) {
  test(
    sport + ' face controls move the requested anatomy in both directions on the shipped rig',
    () => {
      for (const { key, group } of features) {
        const part =
          rigs[sport][sport === 'basketball' ? 'head' : group === 'Ears' ? 'ScalpMat' : 'face'];
        const base = part.original.attributes.position.array;
        const minMovement = sport === 'football' ? 0.0003 : 0.001;
        const [x0, x1, y0, y1, z0, z1] = regions[sport][group];
        for (const fallback of nativeTargets[sport][key] ? [false] : [false, true]) {
          const plus = sculpt(part, { [key]: 100 }, fallback),
            minus = sculpt(part, { [key]: -100 }, fallback);
          let positive = 0,
            negative = 0,
            dot = 0;
          for (let i = 0; i < base.length / 3; i++) {
            const x = Math.abs(base[i * 3]),
              y = base[i * 3 + 1],
              z = base[i * 3 + 2];
            if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue;
            const a = displacement(base, plus, i),
              b = displacement(base, minus, i);
            positive = Math.max(positive, Math.hypot(...a));
            negative = Math.max(negative, Math.hypot(...b));
            dot += a.reduce((sum, v, k) => sum + v * b[k], 0);
          }
          const label = sport + ' ' + key + (fallback ? ' without morph channels' : '');
          assert.ok(
            positive > minMovement && negative > minMovement,
            label + ' must move its region at both endpoints',
          );
          assert.ok(dot < 0, label + ' endpoints must move in opposing directions');
        }
      }
    },
  );

  test(
    sport + ' neutral controls preserve a baked athlete and leave shared model positions intact',
    () => {
      for (const part of Object.values(rigs[sport])) {
        const source = part.geometry.attributes.position.array.slice();
        // Bake an existing authored shape into the athlete before applying neutral edits.
        const original = part.original.clone();
        const target = part.geometry.morphAttributes.position?.find((attr) =>
          attr.array.some((v) => v !== 0),
        );
        if (target) {
          const positions = original.attributes.position.array;
          for (let i = 0; i < positions.length; i++) positions[i] += 0.55 * target.array[i];
        }
        const athlete = { ...part, original };
        const baked = original.attributes.position.array.slice();
        const authored = part.geometry.morphAttributes.position?.[0]?.array.slice();
        const output = original.clone();
        const update = (values) =>
          sculptFace(sport, part.name, part.geometry, original, output, values);
        assert.deepEqual(sculpt(athlete, {}), baked);
        update({ eyeHeight: 100, noseWidth: 60, mouthHeight: -90 });
        update({ eyeHeight: 0, noseWidth: 0, mouthHeight: 0 });
        assert.deepEqual(output.attributes.position.array, baked);
        assert.deepEqual(output.attributes.uv.array, original.attributes.uv.array);
        for (let i = 0; i < original.attributes.normal.array.length; i++) {
          assert.ok(
            Math.abs(output.attributes.normal.array[i] - original.attributes.normal.array[i]) <
              1e-5,
            'neutral shading',
          );
        }
        assert.deepEqual(original.attributes.position.array, baked);
        assert.deepEqual(part.geometry.attributes.position.array, source);
        if (authored) assert.deepEqual(part.geometry.morphAttributes.position[0].array, authored);
      }
    },
  );
}

// Check anatomical direction separately from moving between two distinct endpoints. For paired
// features, outward X changes sign across the midline; lengthening a chin moves its front down.
for (const sport of ['football', 'basketball']) {
  test(sport + ' signed controls widen, raise and project their named features locally', () => {
    const r = regions[sport];
    const signChecks = [
      ['eyeSpacing', 'Eyes', 0, 1],
      ['eyeHeight', 'Eyes', 1, 1],
      ['browHeight', 'Brows', 1, 1],
      ['noseWidth', 'Nose', 0, 1],
      ['noseProjection', 'Nose', 2, 1],
      ['mouthWidth', 'Mouth', 0, 1],
      ['mouthHeight', 'Mouth', 1, 1],
      ['mouthDepth', 'Mouth', 2, 1],
      ['chinHeight', 'Jaw & chin', 1, -1],
      ['chinDepth', 'Jaw & chin', 2, 1],
      ['jawWidth', 'Jaw & chin', 0, 1],
      ['earHeight', 'Ears', 1, 1],
      ['earFlare', 'Ears', 0, 1],
    ];
    for (const [key, group, axis, sign] of signChecks) {
      const part =
        rigs[sport][sport === 'basketball' ? 'head' : group === 'Ears' ? 'ScalpMat' : 'face'];
      const base = part.original.attributes.position.array;
      const plus = sculpt(part, { [key]: 100 });
      const [x0, x1, y0, y1, z0, z1] = r[group];
      let signed = 0,
        magnitude = 0,
        frontPeak = 0,
        backPeak = 0;
      for (let i = 0; i < base.length; i += 3) {
        const x = Math.abs(base[i]),
          y = base[i + 1],
          z = base[i + 2];
        const shift = plus[i + axis] - base[i + axis];
        if (group !== 'Ears' && z < (sport === 'football' ? -0.045 : -0.16))
          backPeak = Math.max(backPeak, Math.abs(shift));
        if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue;
        const d = shift * sign * (axis === 0 ? Math.sign(base[i]) : 1);
        signed += d;
        magnitude += Math.abs(d);
        frontPeak = Math.max(frontPeak, Math.abs(shift));
      }
      assert.ok(
        signed > 0.15 * magnitude,
        sport + ' ' + key + ' must move in its labeled direction',
      );
      assert.ok(
        backPeak < frontPeak * 0.4,
        sport + ' ' + key + ' should leave the back of the head still',
      );
    }
  });
}

test('football facial attachments follow the eye sockets and the internal mouth', () => {
  const r = rigs.football;
  for (const [name, sign] of [
    ['eye_Left', 1],
    ['eye_Right', -1],
    ['lashes', 0],
  ]) {
    const part = r[name],
      base = part.original.attributes.position.array;
    const wider = sculpt(part, { eyeSpacing: 100 }),
      higher = sculpt(part, { eyeHeight: 100 });
    const count = base.length / 3;
    let outward = 0,
      upward = 0;
    for (let i = 0; i < count; i++) {
      const side = sign || Math.sign(base[i * 3]);
      outward += side * (wider[i * 3] - base[i * 3]);
      upward += higher[i * 3 + 1] - base[i * 3 + 1];
    }
    assert.ok(outward / count > 0.0003, name + ' must follow eye spacing');
    assert.ok(upward / count > 0.0003, name + ' must follow eye height');
  }
  const face = r.face,
    base = face.original.attributes.position.array;
  const raised = sculpt(face, { mouthHeight: 100 });
  // The two disconnected strips immediately behind the lips (upper and lower) in face.glb.
  for (const start of [182, 190]) {
    let lift = 0;
    for (let i = start; i < start + 8; i++) lift += raised[3 * i + 1] - base[3 * i + 1];
    assert.ok(lift / 8 > 0.0003, 'inner mouth must follow the lips');
  }
});

test('football face edits keep each eye, lash and inner-mouth strip at its facial seam', () => {
  const face = rigs.football.face;
  const skin = face.original.attributes.position.array;
  for (const [surface, feature] of [
    ['eye_Left', 'eyeSpacing'],
    ['eye_Right', 'eyeSpacing'],
    ['eye_Left', 'eyeHeight'],
    ['eye_Right', 'eyeHeight'],
    ['lashes', 'eyeHeight'],
    ['mouth', 'mouthHeight'],
    ['mouth', 'mouthDepth'],
  ]) {
    const mouth = surface === 'mouth';
    const part = mouth ? face : rigs.football[surface];
    const rest = part.original.attributes.position.array;
    const after = sculpt(part, { [feature]: 100 });
    const afterSkin = mouth ? after : sculpt(face, { [feature]: 100 });
    for (let i = mouth ? 182 : 0; i < (mouth ? 198 : rest.length / 3); i++) {
      let closest = -1,
        distance = Infinity;
      for (let j = 0; j < skin.length / 3; j++) {
        if (mouth && j >= 182 && j < 198) continue;
        const gap = Math.hypot(
          skin[j * 3] - rest[i * 3],
          skin[j * 3 + 1] - rest[i * 3 + 1],
          skin[j * 3 + 2] - rest[i * 3 + 2],
        );
        if (gap < distance) {
          distance = gap;
          closest = j;
        }
      }
      const finalGap = Math.hypot(
        afterSkin[closest * 3] - after[i * 3],
        afterSkin[closest * 3 + 1] - after[i * 3 + 1],
        afterSkin[closest * 3 + 2] - after[i * 3 + 2],
      );
      // The football rig is authored in metres. The flexible inner mouth has more play.
      const tolerance = mouth ? 0.0025 : 0.0005;
      assert.ok(
        Math.abs(finalGap - distance) < tolerance,
        surface + ' must track the nearest face vertex',
      );
    }
  }
});

test('the optimized court rig gives its head renderer the same sculpt channels as the editor', async () => {
  const { prepareBasketballMorphs } = await import(
    '../components/dynasty/live/players/basketball-morphs.ts'
  );
  const editor = rigs.basketball.head;
  const geometry = editor.geometry.clone();
  const bodyShapes = new Set(['appearance_player_leanB_0', 'appearance_player_thickB_0']);
  const body = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ name: 'head' }));
  const authored = prepareBasketballMorphs(body, bodyShapes);
  assert.ok(authored);
  assert.deepEqual(new Set(Object.keys(body.morphTargetDictionary)), bodyShapes);
  assert.equal(body.geometry.morphAttributes.position.length, 2);
  assert.equal(authored.geometry.attributes.position, body.geometry.attributes.position);
  assert.equal(
    authored.geometry.morphAttributes.position.length,
    editor.geometry.morphAttributes.position.length,
  );
  assert.equal(authored.morphTargetDictionary.appearance_facemorphsB_65, 67);
  const game = { ...editor, geometry: authored.geometry };
  for (const { key } of features) {
    for (const setting of [-100, 100]) {
      const values = { [key]: setting };
      assert.deepEqual(sculpt(game, values), sculpt(editor, values), key);
    }
  }
});
