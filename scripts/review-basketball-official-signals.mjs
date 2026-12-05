#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { heading, landmarks, makeRig, readGlb, relative } from './asset-motion-inventory.mjs';

const dir = new URL('../public/assets/players/basketball/', import.meta.url);
const output = new URL(
  '../docs/gameplay-motion-library/basketball-staff-fit-review.json',
  import.meta.url,
);
const read = (file) => JSON.parse(fs.readFileSync(file));
const manifest = read(new URL('catalog.json', dir)).officialSignals;
const model = readGlb(new URL(manifest.model, dir));
const original = readGlb(new URL('models/referee.glb', dir));
const unsigned = fs.readFileSync(new URL(manifest.file, dir));
const { animations } = await new GLTFLoader().parseAsync(
  unsigned.buffer.slice(unsigned.byteOffset, unsigned.byteOffset + unsigned.byteLength),
  '',
);
const round = (v) => Number(v.toFixed(4));
const vector = (p) => p.toArray().map(round);
const distance = (p, a, b) => p[a].distanceTo(p[b]);
const sides = ['left', 'right'];

function poseSeries(clip) {
  const rig = makeRig(model.doc);
  const { points } = landmarks('basketball', 'staff', rig);
  const mixer = new AnimationMixer(rig.root);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  return (time) => {
    action.paused = false;
    action.enabled = true;
    mixer.setTime(time);
    rig.root.updateMatrixWorld(true);
    const pose = Object.fromEntries(
      Object.entries(points).map(([key, node]) => [key, node.getWorldPosition(new Vector3())]),
    );
    const yaw = heading(pose);
    const local = Object.fromEntries(
      Object.entries(pose).map(([k, p]) => [k, relative(p, pose.pelvis, yaw ?? 0)]),
    );
    return { pose, local };
  };
}

const lowest = (p) => Math.min(p.leftFoot.y, p.rightFoot.y);
const extent = (xs) => Math.max(...xs) - Math.min(...xs);
const descriptor = (m, left, right) => ({
  left: round(left),
  right: round(right),
  measure: m,
});

function measuredCue(config, sampled) {
  const { local, pose } = sampled(config.cueSeconds);
  switch (config.clip) {
    case 'timeout-30': {
      const left = distance(local, 'leftHand', 'leftShoulder');
      const right = distance(local, 'rightHand', 'rightShoulder');
      assert(Math.max(left, right) < 0.25);
      assert(Math.abs(local.leftElbow.x - local.rightElbow.x) > 0.77);
      return descriptor('Wrist-to-shoulder distance in meters', left, right);
    }
    case 'timeout-full': {
      const clasp = sampled(0.64).local;
      const initial = distance(clasp, 'leftHand', 'rightHand');
      const wide = distance(local, 'leftHand', 'rightHand');
      assert(initial < 0.21 && wide > 1.43);
      return { claspWristSeparationM: round(initial), extendedWristSeparationM: round(wide) };
    }
    case 'cancel-score': {
      const crossed = sampled(0.44).local;
      assert(crossed.leftHand.x > 0.08 && crossed.rightHand.x < -0.08);
      assert(local.rightHand.x - local.leftHand.x > 1.44);
      return {
        wristOffsetsInCrossedPoseM: [round(crossed.leftHand.x), round(crossed.rightHand.x)],
        extendedWristSeparationM: round(distance(local, 'leftHand', 'rightHand')),
      };
    }
    case 'traveling':
    case 'double-dribble': {
      const windows = Array.from({ length: 35 }, (_, i) => sampled(0.44 + i / 30).local);
      const result = Object.fromEntries(
        sides.map((side) => {
          const hands = windows.map((p) => p[side + 'Hand']);
          const height = extent(hands.map((point) => point.y));
          const depth = extent(hands.map((point) => point.z));
          assert(height > 0.16);
          assert(config.clip === 'traveling' ? depth > 0.16 : depth < 0.105);
          return [side, { heightRangeM: round(height), depthRangeM: round(depth) }];
        }),
      );
      const alternating = windows.map(({ leftHand, rightHand }) => leftHand.y - rightHand.y);
      assert(Math.max(...alternating) > 0.13 && Math.min(...alternating) < -0.13);
      return result;
    }
    default: {
      const high = (side) => pose[side + 'Hand'].y - pose.head.y;
      assert(high('right') > 0.28);
      assert(config.clip === 'made-three-pointer' ? high('left') > 0.28 : high('left') < -0.35);
      return descriptor(
        'Wrist height above the head landmark in meters',
        high('left'),
        high('right'),
      );
    }
  }
}

function handGeometry() {
  const baseNames = new Set(original.doc.nodes.map((node) => node.name));
  const names = new Set(model.doc.nodes.map((node) => node.name));
  for (const name of baseNames) assert(names.has(name));
  const head = makeRig(model.doc);
  return ['l', 'r'].map((side) => {
    const oldMesh = original.doc.nodes.find((n) => n.name.endsWith('_' + side + 'hifiveShape'));
    const node = model.doc.nodes.find((n) => n.name.endsWith('_' + side + 'threeSignalShape'));
    assert.equal(node.extras.defaultVisible, false);
    assert.equal(node.skin, oldMesh.skin);
    const base = original.doc.meshes[oldMesh.mesh].primitives[0];
    const shape = model.doc.meshes[node.mesh].primitives[0];
    assert.equal(base.material, shape.material);
    assert.equal(base.attributes.JOINTS_0, shape.attributes.JOINTS_0);
    assert.equal(base.attributes.WEIGHTS_0, shape.attributes.WEIGHTS_0);
    assert.equal(base.indices, shape.indices);
    const a = original.accessor(base.attributes.POSITION);
    const b = model.accessor(shape.attributes.POSITION);
    assert.equal(a.count, b.count);
    const wrist = head.byName.get('basketball_staff_Hips_' + side.toUpperCase() + 'Hand');
    const origin = wrist.getWorldPosition(new Vector3());
    const sign = side === 'l' ? 1 : -1;
    const local = (accessor, i) =>
      new Vector3()
        .fromArray(accessor.data, i * 3)
        .multiplyScalar(0.3048)
        .sub(origin);
    const named = Array.from({ length: a.count }, (_, i) => {
      const rest = local(a, i);
      const posed = local(b, i);
      return {
        x: rest.x * sign,
        y: rest.y,
        z: rest.z,
        movedX: posed.x * sign,
        movedZ: posed.z,
        shapeChange: rest.distanceTo(posed),
      };
    });
    const longFingers = [
      [0.028, 0.05],
      [0.058, 0.087],
      [0.093, 0.118],
    ].map(([min, max]) => {
      const entries = named.filter((p) => p.z >= min && p.z <= max && p.x > 0.171);
      assert(entries.length > 1);
      assert(entries.every((p) => p.shapeChange < 0.002));
      return round(Math.max(...entries.map((p) => p.movedX)));
    });
    const tuckedThumb = named.filter((p) => p.x > 0.087 && p.x < 0.111 && p.z > 0.105);
    const tuckedPinky = named.filter((p) => p.x > 0.151 && p.y < -0.031 && p.z < 0.019);
    assert(tuckedThumb.length > 2 && tuckedPinky.length > 2);
    assert(Math.max(...tuckedThumb.map((p) => p.movedZ)) < 0.06);
    assert(Math.max(...tuckedPinky.map((p) => p.movedX)) < 0.132);
    return {
      side,
      mesh: node.name,
      vertices: b.count,
      extensionOfThreeRaisedDigitsM: longFingers,
      tuckedThumbLateralExtentM: round(Math.max(...tuckedThumb.map(({ movedZ }) => movedZ))),
      tuckedPinkyLongitudinalExtentM: round(Math.max(...tuckedPinky.map(({ movedX }) => movedX))),
    };
  });
}

const label = (clip) => 'basketball/official-signals/staff/' + clip;
const trials = manifest.clips.map((config) => {
  const { clip, action, cueSeconds, durationSeconds, gestureWindowSeconds, handPose, handMeshes } =
    config;
  const parsed = animations.find((row) => row.name === clip);
  assert(parsed && Math.abs(parsed.duration - durationSeconds) < 0.00001);
  const meshNames = new Set(model.doc.nodes.map((node) => node.name));
  for (const name of [...(handMeshes?.show ?? []), ...(handMeshes?.hide ?? [])])
    assert(meshNames.has(name));
  const sample = poseSeries(parsed);
  const { pose } = sample(cueSeconds);
  const yaw = heading(pose);
  const points = sample(0).pose;
  const frames = Array.from({ length: 120 }, (_, i) => sample((parsed.duration * i) / 119).pose);
  const soleMovement = Math.max(
    ...frames.flatMap((p) =>
      sides.map((side) => p[side + 'Foot'].distanceTo(points[side + 'Foot'])),
    ),
  );
  assert(soleMovement < 0.0001);
  const endpointDistance = Math.sqrt(
    Object.keys(points).reduce(
      (sum, key) => sum + points[key].distanceToSquared(frames.at(-1)[key]),
      0,
    ) / Object.keys(points).length,
  );
  assert(endpointDistance < 0.0001);
  return {
    id: 'basketball-' + action,
    action,
    description: config.description,
    role: 'staff',
    target: 'official',
    model: manifest.model,
    clips: [label(clip)],
    form: 'gesture',
    windowSeconds: [0, durationSeconds],
    cueSeconds,
    heldGestureWindowSeconds: gestureWindowSeconds,
    atCue: {
      leftWristFromShoulderBodyFrameM: vector(relative(pose.leftHand, pose.leftShoulder, yaw)),
      rightWristFromShoulderBodyFrameM: vector(relative(pose.rightHand, pose.rightShoulder, yaw)),
      handSpreadM: round(distance(pose, 'leftHand', 'rightHand')),
      hipAboveLowestAnkleM: round(pose.pelvis.y - lowest(pose)),
    },
    gestureCheck: measuredCue(config, sample),
    horizontalTravelM: 0,
    boundaryPoseRmsM: round(endpointDistance),
    footDriftM: round(soleMovement),
    support: 'playing surface',
    ...(handMeshes ? { handPose, handMeshes } : {}),
  };
});

const hands = handGeometry();
const doc = read(output);
const authoredActions = new Set(trials.map(({ action }) => action));
doc.trials = [...doc.trials.filter(({ action }) => !authoredActions.has(action)), ...trials];
const newCalls = {
  'timeout-30': 'timeout-30-second',
  'timeout-full': 'timeout-60-or-75-second',
};
const bindings = manifest.clips.map(({ clip, action, handPose, handMeshes }) => ({
  call: newCalls[clip] ?? clip,
  action,
  evidence: 'authored-and-browser-previewed',
  ...(handPose ? { handPose, handMeshes } : { handPose: 'open' }),
}));
const replacedCalls = new Set(bindings.map(({ call }) => call));
doc.officialSignalBindings = [
  ...doc.officialSignalBindings.filter(({ call }) => !replacedCalls.has(call)),
  ...bindings,
];
delete doc.unmatchedRuleSignals;
doc.method =
  'Three.js playback on the shared staff rig. The authored signals were checked on the visible referee model at authored speed. Standard GLTFLoader samples verify the signal cues, steady foot positions, and a return to the shared neutral stance.';
doc.authoredOfficials = {
  reference: manifest.reference,
  model: manifest.model,
  bank: manifest.file,
  threeFingerMeshes: hands,
};
if (process.argv.includes('--write')) fs.writeFileSync(output, JSON.stringify(doc, null, 2) + '\n');
console.log(trials.length, 'referee clips passed', hands);
