#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AnimationClip,
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  evaluator,
  heading,
  landmarks,
  makeRig,
  readGlb,
  tracksFor,
} from './asset-motion-inventory.mjs';

const basketball = new URL('../public/assets/players/basketball/', import.meta.url);
const sourceFile = new URL('models/referee.glb', basketball);
const bankFile = 'animations/staff/official-signals.glb';
const modelFile = 'models/referee-signals.glb';
const reference =
  'https://ncaaorg.s3.amazonaws.com/championships/sports/basketball/rules/men/PRMBB_RulesBook.pdf';
const prefix = 'basketball_staff_Hips_';
const arms = ['left', 'right'];
const hz = 30;
const round = (v) => Number(v.toFixed(6));
const toArray = (v) => v.toArray().map(round);
const smooth = (x) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};
const ramp = (a, b, x) => smooth((x - a) / (b - a));
const vec = (x) => new Vector3().fromArray(x);
const unit = (x) => vec(x).normalize();

const signs = {
  'timeout-30': { name: 'Thirty-second timeout', seconds: 1.8, begin: 0.42, end: 1.25, cue: 0.8 },
  'timeout-full': {
    name: 'Full timeout with clasp and spread',
    seconds: 2.25,
    begin: 0.37,
    end: 1.77,
    cue: 1.37,
  },
  'cancel-score': {
    name: 'Cancel score with crossed arms and a horizontal sweep',
    seconds: 1.85,
    begin: 0.35,
    end: 1.36,
    cue: 0.82,
  },
  traveling: {
    name: 'Traveling with circling fists',
    seconds: 2.1,
    begin: 0.38,
    end: 1.65,
    cue: 0.65,
    hands: 'fist',
  },
  'double-dribble': {
    name: 'Illegal dribble with alternating downward palms',
    seconds: 2.1,
    begin: 0.38,
    end: 1.65,
    cue: 0.65,
  },
  'three-point-attempt': {
    name: 'Signal a three-point attempt with one raised hand',
    seconds: 1.87,
    begin: 0.47,
    end: 1.32,
    cue: 0.87,
    hands: 'right-three',
  },
  'made-three-pointer': {
    name: 'Signal a made three-pointer with both arms',
    seconds: 1.93,
    begin: 0.47,
    end: 1.42,
    cue: 0.95,
    hands: 'both-three',
  },
};

const actionByClip = {
  'timeout-30': 'official.timeout-short',
  'timeout-full': 'official.timeout',
  'cancel-score': 'official.cancel-score',
  traveling: 'official.traveling',
  'double-dribble': 'official.double-dribble',
  'three-point-attempt': 'official.signal-three-attempt',
  'made-three-pointer': 'official.signal-two-arms',
};

function handMeshes(handPose) {
  const roles = {
    fist: [
      ['l', 'fistShape'],
      ['r', 'fistShape'],
    ],
    'right-three': [['r', 'threeSignalShape']],
    'both-three': [
      ['l', 'threeSignalShape'],
      ['r', 'threeSignalShape'],
    ],
  };
  const sides = roles[handPose] ?? [];
  return sides.length
    ? {
        show: sides.map(([side, shape]) => 'basketball_staff_' + side + shape),
        hide: sides.map(([side]) => 'basketball_staff_' + side + 'hifiveShape'),
      }
    : null;
}

const arm = (wrist, pole, finger, palm) => ({ wrist, pole, finger, palm });
function stage(signal, t, side) {
  const sign = side === 'left' ? -1 : 1;
  const outward = arm(
    [sign * 0.773, 0.429, -0.043],
    [sign * 0.43, 0.34, -0.09],
    [sign, 0.006, -0.02],
    [0, -1, 0],
  );
  switch (signal) {
    case 'timeout-30':
      return arm(
        [sign * 0.283, 0.524, -0.162],
        [sign * 0.47, 0.49, -0.067],
        [-sign * 0.64, -0.76, 0.13],
        [0, -0.4, 1],
      );
    case 'timeout-full': {
      const handsTogether = arm(
        [sign * 0.083, 0.294 + sign * 0.012, -0.312],
        [sign * 0.408, 0.231, -0.113],
        [-sign, 0.04, -0.05],
        [0, sign * -0.92, 0.32],
      );
      return mix(handsTogether, outward, ramp(0.84, 1.29, t));
    }
    case 'cancel-score': {
      const cross = arm(
        [-sign * 0.127, 0.375 + sign * 0.076, -0.315],
        [sign * 0.381, 0.313, -0.217],
        [-sign, -0.07, -0.06],
        [0, -1, 0],
      );
      return mix(cross, outward, ramp(0.47, 0.83, t));
    }
    case 'traveling': {
      const turn = ((t - 0.38) * Math.PI * 2) / 0.64 + (side === 'left' ? Math.PI : 0);
      return arm(
        [sign * 0.108, 0.318 + Math.sin(turn) * 0.091, -0.386 + Math.cos(turn) * 0.093],
        [sign * 0.358, 0.251, -0.188],
        [-sign * 0.52, Math.cos(turn) * 0.38, -0.75 + Math.sin(turn) * 0.22],
        [0, -1, -0.12],
      );
    }
    case 'double-dribble': {
      const motion = Math.sin(((t - 0.38) * Math.PI * 2) / 0.62) * sign;
      return arm(
        [sign * 0.265, 0.268 + motion * 0.105, -0.397 + motion * 0.036],
        [sign * 0.315, 0.107, -0.104],
        [sign * 0.045, -0.15 - motion * 0.17, -1],
        [0, -1, 0],
      );
    }
    case 'three-point-attempt':
      if (side === 'left') return null;
      return arm([0.325, 0.939, -0.109], [0.498, 0.646, -0.175], [0.08, 1, -0.025], [0, 0, -1]);
    case 'made-three-pointer':
      return arm(
        [sign * 0.318, 0.95, -0.092],
        [sign * 0.462, 0.651, -0.145],
        [sign * 0.055, 1, -0.035],
        [0, 0, -1],
      );
    case 'held-ball':
      return arm(
        [sign * 0.34, 0.67, -0.31],
        [sign * 0.45, 0.35, -0.09],
        [0, 0.06, -1],
        [-sign, 0, 0],
      );
    default:
      throw new Error('Unknown officiating signal ' + signal);
  }
}

function mix(a, b, weight) {
  return Object.fromEntries(
    Object.keys(a).map((key) => [key, vec(a[key]).lerp(vec(b[key]), weight).toArray()]),
  );
}

function point(node) {
  return node.getWorldPosition(new Vector3());
}

function setWorldRotation(node, rotation) {
  const parent = node.parent.getWorldQuaternion(new Quaternion());
  node.quaternion.copy(parent.invert().multiply(rotation)).normalize();
  node.updateWorldMatrix(false, true);
}

function aim(node, child, target) {
  const source = point(child).sub(point(node)).normalize();
  const destination = target.clone().sub(point(node)).normalize();
  const world = node.getWorldQuaternion(new Quaternion());
  setWorldRotation(
    node,
    world.premultiply(new Quaternion().setFromUnitVectors(source, destination)),
  );
}

function basis(finger, palm) {
  const x = finger.clone().normalize();
  const y = palm.clone().addScaledVector(x, -x.dot(palm)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

function setArm(chain, target, body, wristBasis) {
  const { shoulder, elbow, wrist } = chain;
  const base = point(shoulder);
  const upper = base.distanceTo(point(elbow));
  const lower = point(elbow).distanceTo(point(wrist));
  const toward = body(target.wrist).sub(base);
  const length = Math.min(upper + lower - 0.008, toward.length());
  const direction = toward.normalize();
  const pole = body(target.pole).sub(base);
  pole.addScaledVector(direction, -direction.dot(pole)).normalize();
  const along = (upper * upper - lower * lower + length * length) / (2 * length);
  const bend = Math.sqrt(Math.max(0, upper * upper - along * along));
  const elbowTarget = base.clone().addScaledVector(direction, along).addScaledVector(pole, bend);
  const wristTarget = base.clone().addScaledVector(direction, length);
  aim(shoulder, elbow, elbowTarget);
  aim(elbow, wrist, wristTarget);
  const finger = body(target.finger, false);
  const palm = body(target.palm, false);
  setWorldRotation(wrist, basis(finger, palm).multiply(wristBasis.clone().invert()));
}

function neutralRig(source) {
  const rig = makeRig(source.doc);
  // Calibrate the hands in their bind pose. These directions follow the long fingers and palm surface.
  const wristBases = {};
  for (const side of arms) {
    const left = side === 'left';
    const wrist = rig.byName.get(prefix + (left ? 'L' : 'R') + 'Hand');
    const world = wrist.getWorldQuaternion(new Quaternion()).invert();
    wristBases[side] = basis(
      unit([left ? 0.943 : -0.943, -0.145, 0.298]).applyQuaternion(world),
      unit([0.1 * (left ? 1 : -1), -0.88, -0.42]).applyQuaternion(world),
    );
  }
  // Reuse the natural planted stance from the verified referee idle.
  const idle = readGlb(new URL('animations/staff/coaches.glb', basketball));
  const animation = idle.doc.animations.find((clip) => clip.name === 'AFSUf');
  const { points, travel } = landmarks('basketball', 'staff', rig);
  const bind = evaluator(rig, points, travel, tracksFor(idle, animation));
  const neutral = bind(0);
  const rotation = heading(neutral);
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rotation);
  const body = (value, translate = true) =>
    vec(value)
      .applyQuaternion(yaw)
      .add(translate ? neutral.pelvis : new Vector3());
  const chains = Object.fromEntries(
    arms.map((side) => [
      side,
      Object.fromEntries(
        [
          ['Arm', 'shoulder'],
          ['Forearm', 'elbow'],
          ['Hand', 'wrist'],
        ].map(([part, joint]) => [joint, rig.byName.get(prefix + side[0].toUpperCase() + part)]),
      ),
    ]),
  );
  for (const [i, node] of rig.nodes.entries())
    if (source.doc.nodes[i].mesh !== undefined) node.removeFromParent();
  const joints = [];
  rig.root.traverse((item) => {
    if (item !== rig.root) joints.push(item);
  });
  const transforms = joints.map((node) => ({
    node,
    position: node.position.clone(),
    quaternion: node.quaternion.clone(),
    scale: node.scale.clone(),
  }));
  return { rig, transforms, chains, body, wristBases };
}

function makeAnimations(source, specs = signs) {
  const { rig, transforms, chains, body, wristBases } = neutralRig(source);
  const moving = new Set(arms.flatMap((side) => Object.values(chains[side])));
  const reset = () => {
    for (const { node, position, quaternion, scale } of transforms) {
      node.position.copy(position);
      node.quaternion.copy(quaternion);
      node.scale.copy(scale);
    }
    rig.root.updateMatrixWorld(true);
  };
  const animations = Object.entries(specs).map(([id, spec]) => {
    const steps = Math.ceil(spec.seconds * hz);
    const time = Array.from({ length: steps + 1 }, (_, i) => (i * spec.seconds) / steps);
    const curves = new Map([...moving].map((node) => [node, []]));
    for (const t of time) {
      reset();
      const weight = ramp(0, spec.begin, t) * (1 - ramp(spec.end, spec.seconds, t));
      for (const side of arms) {
        const target = stage(id, t, side);
        if (!target || weight === 0) continue;
        const chain = chains[side];
        const prior = Object.values(chain).map((node) => [node, node.quaternion.clone()]);
        setArm(chain, target, body, wristBases[side]);
        for (const [node, q] of prior)
          node.quaternion.copy(q.slerp(node.quaternion, weight)).normalize();
        rig.root.updateMatrixWorld(true);
      }
      for (const [node, curve] of curves) {
        const value = node.quaternion.clone();
        if (curve.length && new Quaternion().fromArray(curve, curve.length - 4).dot(value) < 0)
          value.set(-value.x, -value.y, -value.z, -value.w);
        curve.push(...value.toArray());
      }
    }
    const tracks = transforms.flatMap(({ node, position, quaternion, scale }) => [
      new VectorKeyframeTrack(node.name + '.position', [0], position.toArray()),
      new QuaternionKeyframeTrack(
        node.name + '.quaternion',
        curves.has(node) ? time : [0],
        curves.get(node) ?? quaternion.toArray(),
      ),
      new VectorKeyframeTrack(node.name + '.scale', [0], scale.toArray()),
    ]);
    return new AnimationClip(id, spec.seconds, tracks);
  });
  reset();
  return { rig, animations };
}

function packGLB(doc, binary) {
  const json = Buffer.from(JSON.stringify(doc));
  const jsonPadding = (4 - (json.length % 4)) % 4;
  const binPadding = (4 - (binary.length % 4)) % 4;
  const header = Buffer.alloc(12);
  const jsonChunk = Buffer.alloc(8);
  const binChunk = Buffer.alloc(8);
  const total = 28 + json.length + jsonPadding + binary.length + binPadding;
  [0x46546c67, 2, total].forEach((value, i) => header.writeUInt32LE(value, i * 4));
  jsonChunk.writeUInt32LE(json.length + jsonPadding);
  jsonChunk.writeUInt32LE(0x4e4f534a, 4);
  binChunk.writeUInt32LE(binary.length + binPadding);
  binChunk.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([
    header,
    jsonChunk,
    json,
    Buffer.alloc(jsonPadding, 0x20),
    binChunk,
    binary,
    Buffer.alloc(binPadding),
  ]);
}

function foldHand(source, rig, side, primitive, shape) {
  const isLeft = side === 'l';
  const scale = 0.3048;
  const sign = isLeft ? 1 : -1;
  const origin = point(rig.byName.get(prefix + side.toUpperCase() + 'Hand'));
  const { data, count } = source.accessor(primitive.attributes.POSITION);
  const positions = new Float32Array(data.length);
  for (let i = 0; i < count; i++) {
    const world = new Vector3()
      .fromArray(data, i * 3)
      .multiplyScalar(scale)
      .sub(origin);
    const local = new Vector3(world.x * sign, world.y, world.z);
    const pinky = ramp(0.125, 0.155, local.x) * (1 - ramp(0.019, 0.027, local.z));
    const thumb =
      ramp(0.031, 0.086, local.x) * ramp(0.077, 0.095, local.z) * (1 - ramp(0.112, 0.133, local.x));
    if (shape === 'thumbSignalShape') {
      const curl = ramp(0.09, 0.14, local.x) * (1 - thumb);
      local
        .sub(new Vector3(0.092, -0.008, 0))
        .applyAxisAngle(unit([0, 0, 1]), -1.85 * curl)
        .add(new Vector3(0.092, -0.008, 0));
    } else if (pinky > 0) {
      const joint = new Vector3(0.125, -0.012, 0.009);
      local
        .sub(joint)
        .applyAxisAngle(unit([0, 0, 1]), -1.17 * pinky)
        .add(joint);
      local.z += 0.011 * pinky * pinky;
    }
    if (shape === 'threeSignalShape' && thumb > 0) {
      const joint = new Vector3(0.04, -0.024, 0.073);
      local
        .sub(joint)
        .applyAxisAngle(unit([0, 1, 0]), 1.31 * thumb)
        .add(joint);
      local.y -= 0.006 * thumb;
    }
    local.x *= sign;
    local
      .add(origin)
      .multiplyScalar(1 / scale)
      .toArray(positions, i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const index = source.accessor(primitive.indices);
  const indices = Uint16Array.from(index.data);
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal').array;
  // The bent finger surfaces need independent winding from the open hand.
  let changed = false;
  const p = new Vector3(),
    ab = new Vector3(),
    ac = new Vector3(),
    n = new Vector3(),
    v = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3);
    p.fromArray(positions, a * 3);
    ab.fromArray(positions, b * 3).sub(p);
    ac.fromArray(positions, c * 3).sub(p);
    n.fromArray(normals, a * 3)
      .add(v.fromArray(normals, b * 3))
      .add(v.fromArray(normals, c * 3));
    if (ab.cross(ac).dot(n) >= 0) continue;
    indices[i + 1] = c;
    indices[i + 2] = b;
    changed = true;
  }
  return { position: positions, normal: normals, indices: changed ? indices : null };
}

function makeSignalModel(source, shapes = ['threeSignalShape']) {
  const raw = fs.readFileSync(sourceFile);
  const start = 20 + raw.readUInt32LE(12);
  assert.equal(raw.readUInt32LE(start + 4), 0x004e4942);
  const bin = raw.subarray(start + 8, start + 8 + raw.readUInt32LE(start));
  const doc = structuredClone(source.doc);
  const chunks = [bin];
  let bytes = bin.length;
  const rig = makeRig(source.doc);
  const parts = [];
  if (shapes.includes('thumbSignalShape')) {
    const scene = doc.scenes[doc.scene ?? 0];
    for (const side of ['l', 'r']) {
      const node = doc.nodes.findIndex(
        (entry) => entry.name === 'basketball_staff_' + side + 'fistShape',
      );
      assert(node >= 0);
      if (!scene.nodes.includes(node)) scene.nodes.push(node);
    }
  }
  function append(data, range = false) {
    const index = doc.accessors.length;
    const bufferView = doc.bufferViews.length;
    const view = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    doc.bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: view.length, target: 34962 });
    chunks.push(view);
    bytes += view.length;
    const accessor = { bufferView, componentType: 5126, count: data.length / 3, type: 'VEC3' };
    if (range) {
      const p = [[], [], []];
      for (let i = 0; i < data.length; i++) p[i % 3].push(data[i]);
      accessor.min = p.map((x) => Math.min(...x));
      accessor.max = p.map((x) => Math.max(...x));
    }
    doc.accessors.push(accessor);
    return index;
  }
  for (const [side, shape] of ['l', 'r'].flatMap((side) => shapes.map((shape) => [side, shape]))) {
    const original = doc.nodes.findIndex(
      (node) => node.name === 'basketball_staff_' + side + 'hifiveShape',
    );
    const mesh = structuredClone(doc.meshes[doc.nodes[original].mesh]);
    const name = side + shape;
    mesh.name = name;
    const [primitive] = mesh.primitives;
    const hand = foldHand(source, rig, side, primitive, shape);
    primitive.attributes.POSITION = append(hand.position, true);
    primitive.attributes.NORMAL = append(hand.normal);
    if (hand.indices) {
      const data = Buffer.from(hand.indices.buffer);
      const bufferView = doc.bufferViews.length;
      doc.bufferViews.push({
        buffer: 0,
        byteOffset: bytes,
        byteLength: data.length,
        target: 34963,
      });
      primitive.indices = doc.accessors.length;
      doc.accessors.push({
        bufferView,
        componentType: 5123,
        count: hand.indices.length,
        type: 'SCALAR',
      });
      chunks.push(data, Buffer.alloc((4 - (data.length % 4)) % 4));
      bytes += Math.ceil(data.length / 4) * 4;
    }
    const part = {
      name,
      node: doc.nodes.length,
      mesh: doc.meshes.length,
      morphs: 0,
      defaultVisible: false,
    };
    const node = {
      ...doc.nodes[original],
      mesh: part.mesh,
      name: 'basketball_staff_' + name,
      extras: { defaultVisible: false },
    };
    doc.meshes.push(mesh);
    doc.nodes.push(node);
    const parent = doc.nodes.find((entry) => entry.children?.includes(original));
    if (parent) parent.children.push(part.node);
    else doc.scenes[doc.scene ?? 0].nodes.push(part.node);
    doc.extras.parts.push(part);
    parts.push(part);
  }
  doc.buffers[0].byteLength = bytes;
  return { data: packGLB(doc, Buffer.concat(chunks)), parts };
}

const source = readGlb(sourceFile);
// The standard exporter uses FileReader for its in-memory binary buffer.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
if (process.argv.includes('--live')) {
  const { rig, animations } = makeAnimations(source, {
    'held-ball': { seconds: 1.12, begin: 0.24, end: 0.82 },
  });
  const sources = {
    'coaches.glb': ['AFSUf'],
    'common.glb': ['UNOoC', '3EsyBR'],
    'celebrations.glb': ['1zpsZX', '9LqZ1'],
    'official-signals.glb': ['three-point-attempt', 'made-three-pointer'],
  };
  const { pelvis } = landmarks('basketball', 'staff', rig);
  for (const [name, ids] of Object.entries(sources)) {
    const gltf = readGlb(new URL('animations/staff/' + name, basketball));
    for (const id of ids) {
      const sourceClip = gltf.doc.animations.find((clip) => clip.name === id);
      assert(sourceClip, `Missing official source ${name}/${id}`);
      const tracks = tracksFor(gltf, sourceClip).map(({ track }) => track);
      const translation = tracks.find((track) => track.name === pelvis.name + '.position');
      if (translation) {
        for (let i = 0; i < translation.values.length; i += 3) {
          translation.values[i] = 0;
          translation.values[i + 2] = 0;
        }
      }
      animations.push(new AnimationClip(id, -1, tracks).optimize());
    }
  }
  const signal = animations[0].tracks.find((track) => track.name === pelvis.name + '.position');
  if (signal) signal.values[0] = signal.values[2] = 0;
  // The basketball player and staff share this skeleton layout. Keep the walk's
  // ground-relative stance and transfer only the tracks for staff joints.
  const walkBank = readGlb(new URL('animations/player/cutting-part-03.glb', basketball));
  const walk = walkBank.doc.animations.find(({ name }) => name === 'WSCkO');
  assert(walk, 'Missing official walk source WSCkO');
  const walkTracks = tracksFor(walkBank, walk).flatMap(({ node, track }) => {
    const target = node.replace(/^basketball_player_/, 'basketball_staff_');
    if (!rig.byName.has(target)) return [];
    track.name = target + track.name.slice(node.length);
    if (track.name === pelvis.name + '.position') {
      for (let i = 0; i < track.values.length; i += 3)
        track.values[i] = track.values[i + 2] = 0;
    }
    return [track];
  });
  assert(walkTracks.some(({ name }) => name === pelvis.name + '.position'), 'Missing staff walk hips');
  animations.push(new AnimationClip(walk.name, -1, walkTracks).optimize());
  const output = await new GLTFExporter().parseAsync(rig.root, { binary: true, animations });
  fs.writeFileSync(new URL('animations/staff/live-officials.glb', basketball), Buffer.from(output));
  fs.writeFileSync(
    new URL('models/referee-live.glb', basketball),
    makeSignalModel(source, ['threeSignalShape', 'thumbSignalShape']).data,
  );
  process.exit(0);
}
const { rig, animations } = makeAnimations(source);
const bank = Buffer.from(
  await new GLTFExporter().parseAsync(rig.root, { binary: true, animations }),
);
const model = makeSignalModel(source);
fs.writeFileSync(new URL(bankFile, basketball), bank);
fs.writeFileSync(new URL(modelFile, basketball), model.data);
const catalogURL = new URL('catalog.json', basketball);
const catalog = JSON.parse(fs.readFileSync(catalogURL));
const defaultModel = catalog.models.find((m) => m.file === 'models/referee.glb');
const modelSpec = {
  ...defaultModel,
  file: modelFile,
  bytes: model.data.length,
  parts: [...defaultModel.parts, ...model.parts],
};
const modelIndex = catalog.models.findIndex((m) => m.file === modelFile);
if (modelIndex === -1) catalog.models.push(modelSpec);
else catalog.models[modelIndex] = modelSpec;
const clips = Object.entries(signs).map(([clip, item]) => ({
  clip,
  file: bankFile,
  duration: item.seconds,
  group: 'official-signals',
  motionLabel: { name: item.name, category: 'gesture', confidence: 'authored' },
}));
const library = {
  id: 'official-signals',
  rig: 'staff',
  files: [{ file: bankFile, bytes: bank.length, clips: clips.length }],
  clips,
  issues: [],
  usedBy: ['referee'],
  selectionNote: 'College officiating signals authored for the staff rig.',
};
const libraryIndex = catalog.animations.findIndex((a) => a.id === library.id);
if (libraryIndex === -1) catalog.animations.push(library);
else catalog.animations[libraryIndex] = library;
if (!catalog.animationUsage.referee.libraries.includes(library.id))
  catalog.animationUsage.referee.libraries.push(library.id);
catalog.coverage.staffClipGroups = catalog.animations
  .filter((a) => a.rig === 'staff')
  .reduce((sum, bank) => sum + bank.clips.length, 0);
catalog.officialSignals = {
  reference: {
    title: 'NCAA Men’s Basketball Rulebook, Appendix VIII',
    url: reference,
    printedPages: [139, 140, 141, 145, 148],
  },
  file: bankFile,
  model: modelFile,
  clips: Object.entries(signs).map(([clip, spec]) => ({
    clip,
    action: actionByClip[clip],
    description: spec.name,
    durationSeconds: spec.seconds,
    cueSeconds: spec.cue,
    gestureWindowSeconds: [spec.begin, spec.end],
    ...(spec.hands ? { handPose: spec.hands, handMeshes: handMeshes(spec.hands) } : {}),
  })),
};
const labels = '../labels/basketball-official-signals.json';
if (!catalog.motionLabelCatalogs.includes(labels)) catalog.motionLabelCatalogs.push(labels);
fs.writeFileSync(catalogURL, JSON.stringify(catalog, null, 2) + '\n');
fs.writeFileSync(
  new URL(labels, basketball),
  JSON.stringify(
    {
      labels: clips.map((clip) => ({
        library: library.id,
        rig: library.rig,
        clip: clip.clip,
        ...clip.motionLabel,
      })),
    },
    null,
    2,
  ) + '\n',
);
const labelIndexURL = new URL('../labels/index.json', basketball);
const labelIndex = JSON.parse(fs.readFileSync(labelIndexURL));
labelIndex.datasets['basketball-official-signals.json'] = {
  entries: clips.length,
  named: clips.length,
  confidence: { authored: clips.length },
};
labelIndex.confidenceDefinitions.authored =
  'A motion created for the project with a defined action and cue.';
fs.writeFileSync(labelIndexURL, JSON.stringify(labelIndex, null, 2) + '\n');
console.log({
  clips: clips.length,
  animationBankBytes: bank.length,
  refereeVariantBytes: model.data.length,
});
