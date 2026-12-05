#!/usr/bin/env node
/* Inventory existing character animations without rendering or modifying assets. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
const repo = fileURLToPath(new URL('..', import.meta.url));
const assetRoot = path.join(repo, 'public/assets/players');
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? null : process.argv[i + 1];
};
const out = path.resolve(arg('--out') || path.join(repo, 'docs/animation-inventory'));
const limit = Number(arg('--limit') || Infinity);
const sports = arg('--sport') ? [arg('--sport')] : ['football', 'basketball'];
const settings = {
  sampleHz: 60,
  comparisonPhases: 9,
  nearMotion: {
    poseRmsM: 0.06,
    maxLandmarkRmsM: 0.12,
    trajectoryRmsM: 0.1,
    maxDurationRatio: 1.25,
    headingDifferenceDegrees: 15,
    maxJointAngleDegrees: 25,
  },
};
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const rounded = (x) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null);
const tidy = (x) =>
  Array.isArray(x)
    ? x.map(tidy)
    : x && typeof x === 'object'
      ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tidy(v)]))
      : typeof x === 'number'
        ? rounded(x)
        : x;
const count = (list) => {
  const c = {};
  for (const x of list) c[x] = (c[x] || 0) + 1;
  return c;
};
const quantiles = (list) => {
  const a = list.filter(Number.isFinite).sort((a, b) => a - b);
  return a.length
    ? {
        min: a[0],
        p25: a[Math.floor((a.length - 1) * 0.25)],
        median: a[Math.floor((a.length - 1) * 0.5)],
        p75: a[Math.floor((a.length - 1) * 0.75)],
        p95: a[Math.floor((a.length - 1) * 0.95)],
        max: a[a.length - 1],
      }
    : null;
};
function readGlb(file) {
  const data = fs.readFileSync(file);
  const raw = data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data;
  assert.equal(raw.readUInt32LE(0), 0x46546c67);
  assert.equal(raw.readUInt32LE(4), 2);
  let doc, bin;
  for (let pos = 12; pos < raw.length; ) {
    const size = raw.readUInt32LE(pos),
      type = raw.readUInt32LE(pos + 4);
    if (type === 0x4e4f534a) doc = JSON.parse(raw.subarray(pos + 8, pos + 8 + size));
    if (type === 0x004e4942) bin = raw.subarray(pos + 8, pos + 8 + size);
    pos += 8 + size;
  }
  assert(doc && bin);
  const cache = new Map();
  function accessor(index) {
    if (cache.has(index)) return cache.get(index);
    const a = doc.accessors[index];
    const view = doc.bufferViews[a.bufferView];
    const dims = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
    assert(dims);
    const types = {
      5126: [4, 'readFloatLE'],
      5125: [4, 'readUInt32LE'],
      5123: [2, 'readUInt16LE'],
      5122: [2, 'readInt16LE'],
      5121: [1, 'readUInt8'],
      5120: [1, 'readInt8'],
    };
    const [bytes, method] = types[a.componentType] || [];
    assert(bytes);
    const data = new Float32Array(a.count * dims);
    const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType];
    assert(!a.normalized || max);
    function copyRow(offset, index) {
      for (let j = 0; j < dims; j++) {
        const value = bin[method](offset + j * bytes);
        data[index * dims + j] = a.normalized
          ? Math.max(max === 127 || max === 32767 ? -1 : 0, value / max)
          : value;
      }
    }
    if (view) {
      assert.equal(view.buffer || 0, 0);
      const start = (view.byteOffset || 0) + (a.byteOffset || 0);
      const stride = view.byteStride || bytes * dims;
      for (let i = 0; i < a.count; i++) copyRow(start + i * stride, i);
    }
    if (a.sparse) {
      const { count, indices, values } = a.sparse;
      const indexView = doc.bufferViews[indices.bufferView];
      const valueView = doc.bufferViews[values.bufferView];
      assert.equal(indexView.buffer || 0, 0);
      assert.equal(valueView.buffer || 0, 0);
      assert([5121, 5123, 5125].includes(indices.componentType));
      const [indexBytes, readIndex] = types[indices.componentType];
      const indexStart = (indexView.byteOffset || 0) + (indices.byteOffset || 0);
      const valueStart = (valueView.byteOffset || 0) + (values.byteOffset || 0);
      for (let i = 0; i < count; i++) {
        const index = bin[readIndex](indexStart + i * indexBytes);
        assert(index < a.count);
        copyRow(valueStart + i * dims * bytes, index);
      }
    }
    const result = { data, dims, count: a.count };
    cache.set(index, result);
    return result;
  }
  return { doc, accessor };
}
function makeRig(doc) {
  const nodes = doc.nodes.map((n) => {
    const o = new THREE.Object3D();
    o.name = n.name || '';
    if (n.matrix) {
      new THREE.Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale);
    } else {
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation);
      if (n.scale) o.scale.fromArray(n.scale);
    }
    return o;
  });
  for (let i = 0; i < nodes.length; i++)
    for (const child of doc.nodes[i].children || []) nodes[i].add(nodes[child]);
  const root = new THREE.Group();
  for (const n of nodes) if (!n.parent) root.add(n);
  root.updateMatrixWorld(true);
  const byName = new Map(nodes.map((n) => [n.name, n]));
  const rest = nodes.map((n) => [n, n.position.clone(), n.quaternion.clone(), n.scale.clone()]);
  return {
    root,
    nodes,
    byName,
    reset() {
      for (const [n, p, q, s] of rest) {
        n.position.copy(p);
        n.quaternion.copy(q);
        n.scale.copy(s);
      }
      root.updateMatrixWorld(true);
    },
  };
}
function landmarks(sport, role, rig) {
  const p =
    sport === 'football'
      ? role === 'player'
        ? 'football_player_'
        : 'football_staff_'
      : role === 'player'
        ? 'basketball_player_Hips_'
        : 'basketball_staff_Hips_';
  const names =
    sport === 'football'
      ? {
          pelvis: 'main',
          head: 'headend',
          leftShoulder: 'lshoulder',
          rightShoulder: 'rshoulder',
          leftElbow: 'lelbow',
          rightElbow: 'relbow',
          leftHand: 'lwrist',
          rightHand: 'rwrist',
          leftKnee: 'lknee',
          rightKnee: 'rknee',
          leftFoot: 'lankle',
          rightFoot: 'rankle',
          leftBallGrip: 'LFOOTBALL',
          rightBallGrip: 'RFOOTBALL',
        }
      : {
          pelvis: 'Hips',
          head: 'Head',
          leftShoulder: 'LArm',
          rightShoulder: 'RArm',
          leftElbow: 'LForearm',
          rightElbow: 'RForearm',
          leftHand: 'LHand',
          rightHand: 'RHand',
          leftKnee: 'LShin',
          rightKnee: 'RShin',
          leftFoot: 'LFoot',
          rightFoot: 'RFoot',
          leftBallGrip: 'LHandBallSnap',
          rightBallGrip: 'RHandBallSnap',
        };
  if (role === 'hands') {
    const wrist = [...rig.byName.keys()].find((n) => /_(?:l|r)wrist$/.test(n));
    assert(wrist);
    const prefix = wrist.slice(0, -6),
      side = wrist.slice(-6, -5);
    const found = { wrist: rig.byName.get(wrist) };
    for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      const n = rig.byName.get(prefix + side + finger + 'Hi');
      if (n) found[finger] = n;
    }
    return { points: found, travel: found.wrist, pelvis: null };
  }
  const points = Object.fromEntries(
    Object.entries(names)
      .map(([k, n]) => [k, rig.byName.get(p + n)])
      .filter(([, v]) => v),
  );
  return {
    points,
    travel: sport === 'football' ? rig.byName.get(p + 'motion') : points.pelvis,
    pelvis: points.pelvis,
  };
}
function tracksFor(glb, a) {
  return a.channels.map((ch) => {
    const s = a.samplers[ch.sampler],
      name = glb.doc.nodes[ch.target.node].name,
      property = { translation: 'position', rotation: 'quaternion', scale: 'scale' }[
        ch.target.path
      ];
    assert(property, 'Only skeletal TRS tracks are supported');
    assert(['LINEAR', 'STEP'].includes(s.interpolation || 'LINEAR'));
    const input = glb.accessor(s.input),
      output = glb.accessor(s.output);
    assert.equal(input.count, output.count);
    const Klass =
      property === 'quaternion' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    const track = new Klass(
      name + '.' + property,
      input.data,
      output.data,
      (s.interpolation || 'LINEAR') === 'STEP'
        ? THREE.InterpolateDiscrete
        : THREE.InterpolateLinear,
    );
    return {
      node: name,
      path: ch.target.path,
      property,
      track,
      times: input.data,
      values: output.data,
      dims: output.dims,
      interpolation: s.interpolation || 'LINEAR',
    };
  });
}
function skeletonKey(doc) {
  return sha(
    JSON.stringify(
      doc.nodes.map((n) => ({
        name: n.name,
        children: n.children || [],
        translation: n.translation || [0, 0, 0],
        rotation: n.rotation || [0, 0, 0, 1],
        scale: n.scale || [1, 1, 1],
        matrix: n.matrix || null,
      })),
    ),
  );
}
function exactKey(skeleton, tracks) {
  const chunks = [skeleton];
  for (const t of [...tracks].sort((a, b) =>
    (a.node + '/' + a.path).localeCompare(b.node + '/' + b.path),
  )) {
    chunks.push(
      t.node,
      t.path,
      t.interpolation,
      sha(Buffer.from(t.times.buffer, t.times.byteOffset, t.times.byteLength)),
      sha(Buffer.from(t.values.buffer, t.values.byteOffset, t.values.byteLength)),
    );
  }
  return sha(chunks.join('|'));
}
function constantTracks(tracks) {
  return tracks.every((t) => {
    for (let k = t.dims; k < t.values.length; k += t.dims) {
      if (t.property === 'quaternion') {
        const a = new THREE.Quaternion().fromArray(t.values).normalize(),
          b = new THREE.Quaternion().fromArray(t.values, k).normalize();
        const sign = a.dot(b) < 0 ? -1 : 1;
        const av = a.toArray(),
          bv = b.toArray();
        for (let j = 0; j < 4; j++) if (Math.abs(av[j] - bv[j] * sign) > 1e-7) return false;
      } else
        for (let j = 0; j < t.dims; j++)
          if (Math.abs(t.values[k + j] - t.values[j]) > 1e-7) return false;
    }
    return true;
  });
}
function evaluator(rig, points, travel, tracks) {
  const needed = new Set();
  for (const node of [...Object.values(points), travel].filter(Boolean))
    for (let n = node; n; n = n.parent) needed.add(n);
  const active = tracks
    .map((t) => ({
      ...t,
      nodeObject: rig.byName.get(t.node),
      interpolant: t.track.createInterpolant(),
    }))
    .filter((t) => needed.has(t.nodeObject));
  return (time) => {
    for (const t of active) t.nodeObject[t.property].fromArray(t.interpolant.evaluate(time));
    rig.root.updateMatrixWorld(true);
    return Object.fromEntries(
      Object.entries(points).map(([k, n]) => [
        k,
        new THREE.Vector3().setFromMatrixPosition(n.matrixWorld),
      ]),
    );
  };
}
function heading(points) {
  if (!points.leftShoulder || !points.rightShoulder) return null;
  const right = points.rightShoulder.clone().sub(points.leftShoulder);
  if (Math.hypot(right.x, right.z) < 0.05) return null;
  return Math.atan2(-right.z, right.x); // Anatomical right is +X; right cross up defines +Z.
}
function relative(v, origin, yaw) {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  return v.clone().sub(origin).applyQuaternion(q);
}
function statsPoint(list, times) {
  if (!list.length) return null;
  let length = 0,
    maxSpeed = 0;
  for (let i = 1; i < list.length; i++) {
    const d = list[i].distanceTo(list[i - 1]);
    length += d;
    maxSpeed = Math.max(maxSpeed, d / (times[i] - times[i - 1]));
  }
  return {
    start: list[0].toArray(),
    end: list.at(-1).toArray(),
    minimum: [0, 1, 2].map((k) => Math.min(...list.map((p) => p.getComponent(k)))),
    maximum: [0, 1, 2].map((k) => Math.max(...list.map((p) => p.getComponent(k)))),
    pathLengthM: length,
    maxSpeedMps: maxSpeed,
  };
}
function lowFootWindows(list, times) {
  if (!list) return null;
  const floor = Math.min(...list.map((v) => v.y));
  const intervals = [];
  let start = null;
  for (let i = 0; i < list.length; i++) {
    const speed = i
      ? list[i].distanceTo(list[i - 1]) / (times[i] - times[i - 1])
      : list.length > 1
        ? list[1].distanceTo(list[0]) / (times[1] - times[0])
        : 0;
    const yes = list[i].y <= floor + 0.04 && speed <= 0.35;
    if (yes && start === null) start = times[i];
    if (start !== null && (!yes || i === list.length - 1)) {
      intervals.push([start, times[yes ? i : Math.max(0, i - 1)]]);
      start = null;
    }
  }
  return {
    referenceMinimumY: floor,
    maxHeightAboveMinimumM: 0.04,
    maxWorldSpeedMps: 0.35,
    intervalsSeconds: intervals,
  };
}
function measure(rig, map, tracks, duration) {
  rig.reset();
  const evaluate = evaluator(rig, map.points, map.travel, tracks),
    countSamples = Math.max(1, Math.ceil(duration * settings.sampleHz));
  const times = Array.from({ length: countSamples + 1 }, (_, i) => (duration * i) / countSamples);
  const points = Object.fromEntries(Object.keys(map.points).map((k) => [k, []]));
  const travel = [],
    headings = [];
  let origin, initialYaw;
  for (const time of times) {
    const pose = evaluate(time);
    for (const [k, v] of Object.entries(pose)) points[k].push(v);
    const root = new THREE.Vector3().setFromMatrixPosition(map.travel.matrixWorld);
    travel.push(root);
    const yaw = heading(pose);
    headings.push(yaw);
    if (origin === undefined) {
      origin = root.clone();
      initialYaw = yaw ?? 0;
    }
  }
  let length = 0,
    peakSpeed = 0;
  for (let i = 1; i < travel.length; i++) {
    const d = Math.hypot(travel[i].x - travel[i - 1].x, travel[i].z - travel[i - 1].z);
    length += d;
    peakSpeed = Math.max(peakSpeed, d / (times[i] - times[i - 1]));
  }
  let turn = 0;
  for (let i = 1; i < headings.length; i++)
    if (headings[i] !== null && headings[i - 1] !== null) {
      let delta = headings[i] - headings[i - 1];
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      turn += delta;
    }
  const pointNames = Object.keys(points);
  const endpoints = { start: {}, end: {} };
  let closureSum = 0,
    closureMax = 0;
  for (const name of pointNames) {
    const p0 = relative(points[name][0], travel[0], headings[0] ?? 0),
      p1 = relative(points[name].at(-1), travel.at(-1), headings.at(-1) ?? 0);
    endpoints.start[name] = p0.toArray();
    endpoints.end[name] = p1.toArray();
    const d = p0.distanceTo(p1);
    closureSum += d * d;
    closureMax = Math.max(closureMax, d);
  }
  const phases = Array.from(
    { length: settings.comparisonPhases },
    (_, i) => (duration * i) / (settings.comparisonPhases - 1),
  );
  const signature = [],
    trajectory = [],
    quaternions = [];
  const yawInverse = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    -initialYaw,
  );
  for (const time of phases) {
    const pose = evaluate(time),
      r = new THREE.Vector3().setFromMatrixPosition(map.travel.matrixWorld);
    trajectory.push(...relative(r, origin, initialYaw));
    for (const name of pointNames) {
      signature.push(...relative(pose[name], r, initialYaw));
      const q = new THREE.Quaternion();
      map.points[name].matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3());
      quaternions.push(...q.premultiply(yawInverse));
    }
  }
  let endpointOrientationMax = 0;
  const endOffset = (settings.comparisonPhases - 1) * pointNames.length * 4;
  for (let k = 0; k < pointNames.length * 4; k += 4) {
    let dot = 0;
    for (let j = 0; j < 4; j++) dot += quaternions[k + j] * quaternions[endOffset + k + j];
    endpointOrientationMax = Math.max(
      endpointOrientationMax,
      (2 * Math.acos(Math.min(1, Math.abs(dot))) * 180) / Math.PI,
    );
  }
  const ranges = Object.fromEntries(pointNames.map((k) => [k, statsPoint(points[k], times)]));
  const pelvis = points.pelvis || null;
  const handFeatures = {};
  for (const side of ['left', 'right']) {
    const hand = points[side + 'Hand'];
    if (!hand) continue;
    const relativeHeights = hand.map((p, i) => p.y - (pelvis ? pelvis[i].y : travel[i].y));
    handFeatures[side] = {
      heightAbovePelvisM: { min: Math.min(...relativeHeights), max: Math.max(...relativeHeights) },
      aboveHeadSampleFraction: points.head
        ? hand.filter((p, i) => p.y > points.head[i].y).length / hand.length
        : null,
    };
  }
  const spread =
    points.leftHand && points.rightHand
      ? points.leftHand.map((p, i) => p.distanceTo(points.rightHand[i]))
      : null;
  const net = relative(travel.at(-1), travel[0], initialYaw);
  const metrics = {
    sampleCount: times.length,
    translationNode: map.travel.name,
    landmarkNodes: Object.fromEntries(Object.entries(map.points).map(([k, n]) => [k, n.name])),
    horizontalTravel: {
      netDisplacementM: Math.hypot(net.x, net.z),
      pathLengthM: length,
      meanSpeedMps: duration ? length / duration : 0,
      peakSampleSpeedMps: peakSpeed,
      netInInitialBodyFrameM: net.toArray(),
    },
    pelvisHeightM: pelvis
      ? {
          start: pelvis[0].y,
          end: pelvis.at(-1).y,
          min: Math.min(...pelvis.map((v) => v.y)),
          max: Math.max(...pelvis.map((v) => v.y)),
        }
      : null,
    heading: {
      method: map.pelvis ? 'horizontal shoulder line' : 'not applicable to hand attachment rigs',
      initialReliable: headings[0] !== null,
      reliableSampleFraction: headings.filter((x) => x !== null).length / headings.length,
      changeDegrees: map.pelvis ? (turn * 180) / Math.PI : null,
    },
    landmarks: ranges,
    hands: handFeatures,
    handSeparationM: spread
      ? {
          min: Math.min(...spread),
          max: Math.max(...spread),
          within15cmSampleFraction: spread.filter((x) => x <= 0.15).length / spread.length,
        }
      : null,
    lowFootSpeedWindows: {
      left: lowFootWindows(points.leftFoot, times),
      right: lowFootWindows(points.rightFoot, times),
    },
    endpointPose: {
      coordinateFrame:
        'translation removed; each endpoint independently aligned by shoulder heading',
      ...endpoints,
      rmsDifferenceM: Math.sqrt(closureSum / pointNames.length),
      maxLandmarkDifferenceM: closureMax,
      maxJointOrientationDifferenceDegrees: endpointOrientationMax,
    },
    trajectorySamples: {
      timesSeconds: phases,
      positionsInInitialBodyFrameM: Array.from({ length: phases.length }, (_, i) =>
        trajectory.slice(i * 3, i * 3 + 3),
      ),
    },
  };
  return {
    metrics,
    signature: new Float32Array(signature),
    trajectory: new Float32Array(trajectory),
    quaternions: new Float32Array(quaternions),
    pointNames,
    initialYaw,
    verify: (time) => {
      const pose = evaluate(time);
      return Object.fromEntries(Object.entries(pose).map(([k, v]) => [k, v.toArray()]));
    },
  };
}
function verifyMixer(rig, map, tracks, duration, measurement) {
  const times = [0, duration * 0.17, duration * 0.63, duration];
  const expected = times.map((t) => measurement.verify(t));
  rig.reset();
  const clip = new THREE.AnimationClip(
    'inventory-check',
    duration,
    tracks.filter((t) => rig.byName.has(t.node)).map((t) => t.track),
  );
  const mixer = new THREE.AnimationMixer(rig.root),
    action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  let max = 0;
  for (let i = 0; i < times.length; i++) {
    mixer.setTime(times[i]);
    rig.root.updateMatrixWorld(true);
    for (const [name, n] of Object.entries(map.points)) {
      const actual = new THREE.Vector3().setFromMatrixPosition(n.matrixWorld),
        want = new THREE.Vector3().fromArray(expected[i][name]);
      max = Math.max(max, actual.distanceTo(want));
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(rig.root);
  assert(max < 1e-5, 'Measurement differs from AnimationMixer: ' + max);
  return { sampleTimesSeconds: times, maxWorldLandmarkErrorM: max };
}
function signals(sport, lib, label, events, metrics, constant) {
  const result = [];
  if (constant) result.push({ name: 'constant-skeletal-tracks', basis: 'track-values' });
  if (
    !constant &&
    metrics.endpointPose.rmsDifferenceM < 0.04 &&
    metrics.endpointPose.maxJointOrientationDifferenceDegrees < 12
  )
    result.push({ name: 'close-endpoint-pose-candidate', basis: 'measurement' });
  if (!constant && metrics.horizontalTravel.pathLengthM < 0.05)
    result.push({ name: 'limited-horizontal-travel', basis: 'measurement' });
  if (metrics.horizontalTravel.pathLengthM > 0.5)
    result.push({ name: 'horizontal-travel-over-50cm', basis: 'measurement' });
  if (metrics.pelvisHeightM && metrics.pelvisHeightM.max - metrics.pelvisHeightM.min > 0.25)
    result.push({ name: 'pelvis-height-range-over-25cm', basis: 'measurement' });
  for (const side of ['left', 'right'])
    if (metrics.hands[side]?.aboveHeadSampleFraction > 0.2)
      result.push({ name: side + '-hand-above-head', basis: 'measurement' });
  if (label.category) result.push({ name: label.category, basis: 'existing-description-category' });
  if (sport === 'basketball') {
    result.push({ name: lib.id, basis: 'bank-membership' });
    const rules = [
      [/Dribble|BALL_BOUNCE/, 'ball-bounce-or-dribble'],
      [/SlamDunk|SlamBig|RimRelease|Sfx_Rim[12]/, 'rim-interaction'],
      [/Sfx_Catch/, 'catch'],
      [/Sfx_Block|BackboardSlap/, 'block-or-backboard'],
      [/HumanImpact_Collision/, 'collision'],
      [/HumanImpact_Fall/, 'fall'],
      [/PlyrLanding/, 'landing'],
    ];
    for (const [pattern, name] of rules)
      if (events.some((e) => pattern.test(e.name || '')))
        result.push({ name, basis: 'named-event-tag' });
  }
  return result;
}
function nearPairs(records, internals) {
  const representatives = records.filter((r) => r.exactMotion.representative === r.key),
    edges = new Map(),
    groups = [];
  let comparisons = 0;
  for (let i = 0; i < representatives.length; i++) {
    const a = representatives[i],
      ma = a.measurements,
      ia = internals.get(a.key);
    edges.set(a.key, edges.get(a.key) || []);
    for (let j = i + 1; j < representatives.length; j++) {
      const b = representatives[j],
        mb = b.measurements,
        ib = internals.get(b.key);
      if (
        a.compatibility !== b.compatibility ||
        ia.pointNames.join('|') !== ib.pointNames.join('|')
      )
        continue;
      if (
        Math.max(a.durationSeconds, b.durationSeconds) /
          Math.max(0.000001, Math.min(a.durationSeconds, b.durationSeconds)) >
        settings.nearMotion.maxDurationRatio
      )
        continue;
      if (
        !ma.heading.initialReliable ||
        !mb.heading.initialReliable ||
        ma.heading.reliableSampleFraction < 0.8 ||
        mb.heading.reliableSampleFraction < 0.8
      ) {
        if (a.role !== 'hands') continue;
      }
      if (
        Math.abs((ma.heading.changeDegrees || 0) - (mb.heading.changeDegrees || 0)) >
        settings.nearMotion.headingDifferenceDegrees
      )
        continue;
      if (Math.abs(ma.horizontalTravel.pathLengthM - mb.horizontalTravel.pathLengthM) > 0.25)
        continue;
      let trajectorySum = 0;
      for (let k = 0; k < ia.trajectory.length; k++)
        trajectorySum += (ia.trajectory[k] - ib.trajectory[k]) ** 2;
      const trajectoryRms = Math.sqrt(trajectorySum / settings.comparisonPhases);
      if (trajectoryRms > settings.nearMotion.trajectoryRmsM) continue;
      comparisons++;
      const pointCount = ia.pointNames.length;
      let sum = 0,
        max = 0;
      const perPoint = new Float64Array(pointCount);
      for (let k = 0; k < ia.signature.length; k++) {
        const d = (ia.signature[k] - ib.signature[k]) ** 2;
        sum += d;
        perPoint[Math.floor(k / 3) % pointCount] += d;
      }
      const rms = Math.sqrt(sum / (settings.comparisonPhases * pointCount));
      if (rms > settings.nearMotion.poseRmsM) continue;
      for (const x of perPoint) max = Math.max(max, Math.sqrt(x / settings.comparisonPhases));
      if (max > settings.nearMotion.maxLandmarkRmsM) continue;
      let maxAngle = 0;
      for (let k = 0; k < ia.quaternions.length; k += 4) {
        let dot = 0;
        for (let x = 0; x < 4; x++) dot += ia.quaternions[k + x] * ib.quaternions[k + x];
        maxAngle = Math.max(maxAngle, (2 * Math.acos(Math.min(1, Math.abs(dot))) * 180) / Math.PI);
        if (maxAngle > settings.nearMotion.maxJointAngleDegrees) break;
      }
      if (maxAngle > settings.nearMotion.maxJointAngleDegrees) continue;
      const score = {
        poseRmsM: rms,
        maxLandmarkRmsM: max,
        trajectoryRmsM: trajectoryRms,
        maxJointAngleDegrees: maxAngle,
      };
      edges.get(a.key).push({ key: b.key, ...score });
      if (!edges.has(b.key)) edges.set(b.key, []);
      edges.get(b.key).push({ key: a.key, ...score });
    }
  }
  const remaining = new Set(representatives.map((r) => r.key));
  const ordered = [...representatives].sort(
    (a, b) =>
      (edges.get(b.key)?.length || 0) - (edges.get(a.key)?.length || 0) ||
      a.key.localeCompare(b.key),
  );
  for (const anchor of ordered) {
    if (!remaining.has(anchor.key)) continue;
    const members = (edges.get(anchor.key) || []).filter((x) => remaining.has(x.key));
    if (!members.length) continue;
    const id = 'similar-' + String(groups.length + 1).padStart(4, '0');
    remaining.delete(anchor.key);
    for (const x of members) remaining.delete(x.key);
    groups.push({
      id,
      representative: anchor.key,
      members: [
        {
          key: anchor.key,
          poseRmsM: 0,
          maxLandmarkRmsM: 0,
          trajectoryRmsM: 0,
          maxJointAngleDegrees: 0,
        },
        ...members.sort((a, b) => a.poseRmsM - b.poseRmsM),
      ],
      meaning:
        'Representative-centered similarity candidates, not interchangeable gameplay actions.',
    });
  }
  for (const r of records) {
    const canonical = r.exactMotion.representative;
    r.similarMotionCandidates = (edges.get(canonical) || [])
      .sort((a, b) => a.poseRmsM - b.poseRmsM)
      .slice(0, 3);
  }
  return {
    groups,
    representativePairsTested: comparisons,
    candidatePairCount: [...edges.values()].reduce((s, a) => s + a.length, 0) / 2,
  };
}
function summarize(records, near, verification) {
  const roles = {};
  for (const role of [...new Set(records.map((r) => r.role))]) {
    const rows = records.filter((r) => r.role === role),
      exact = new Set(rows.map((r) => r.exactMotion.group));
    roles[role] = {
      exports: rows.length,
      exactMotionGroups: exact.size,
      duplicateExportsWithinCompatibility: rows.length - exact.size,
      constantSkeletalTrackExports: rows.filter((r) => r.constantSkeletalTracks).length,
      loopFlags: count(rows.map((r) => (r.loop === null ? 'missing' : String(r.loop)))),
      descriptions: count(rows.map((r) => r.description.category || 'unknown')),
      durationsSeconds: quantiles(rows.map((r) => r.durationSeconds)),
      horizontalPathLengthM: quantiles(
        rows.map((r) => r.measurements.horizontalTravel.pathLengthM),
      ),
      meanHorizontalSpeedMps: quantiles(
        rows.map((r) => r.measurements.horizontalTravel.meanSpeedMps),
      ),
      endpointPoseRmsM: quantiles(rows.map((r) => r.measurements.endpointPose.rmsDifferenceM)),
      eventCoverage: {
        clipsWithEvents: rows.filter((r) => r.events.length).length,
        timedEvents: rows.reduce(
          (s, r) => s + r.events.filter((e) => Number.isFinite(e.time)).length,
          0,
        ),
        untimedEvents: rows.reduce(
          (s, r) => s + r.events.filter((e) => !Number.isFinite(e.time)).length,
          0,
        ),
      },
      unboundTrackTargets: rows
        .filter((r) => r.unboundTrackTargets.length)
        .map((r) => ({ key: r.key, targets: r.unboundTrackTargets })),
    };
  }
  const libraries = [...new Set(records.map((r) => r.library + '|' + r.role))].map((k) => {
    const [library, role] = k.split('|'),
      rows = records.filter((r) => r.library === library && r.role === role);
    return {
      library,
      role,
      exports: rows.length,
      exactRepresentatives: new Set(rows.map((r) => r.exactMotion.representative)).size,
      descriptionCategories: count(rows.map((r) => r.description.category || 'unknown')),
      constantTracks: rows.filter((r) => r.constantSkeletalTracks).length,
      durationSeconds: quantiles(rows.map((r) => r.durationSeconds)),
      medianHorizontalSpeedMps: quantiles(
        rows.map((r) => r.measurements.horizontalTravel.meanSpeedMps),
      )?.median,
    };
  });
  return {
    exports: records.length,
    roles,
    libraries,
    similarity: {
      representativeCenteredGroups: near.groups.length,
      uniqueMotionRepresentativesInGroups: near.groups.reduce((s, g) => s + g.members.length, 0),
      candidatePairs: near.candidatePairCount,
      representativePairsTested: near.representativePairsTested,
    },
    events: count(records.flatMap((r) => r.events.map((e) => e.name || 'numeric-kind:' + e.kind))),
    signals: count(records.flatMap((r) => r.signals.map((s) => s.basis + ':' + s.name))),
    measurementVerification: verification,
    unconfirmed: [
      'Gameplay action suitability and success/failure',
      'Ball release/catch timing where not independently authored',
      'Paired animation alignment',
      'Whether a short clip is a fragment or a complete action',
      'Foot contact and loop quality in an actual gameplay sequence',
    ],
  };
}
function buildSport(sport) {
  assert(['football', 'basketball'].includes(sport));
  const cat = JSON.parse(fs.readFileSync(path.join(assetRoot, sport, 'catalog.json')));
  const labelFiles = cat.motionLabelCatalogs.map((f) => path.resolve(assetRoot, sport, f));
  const labels = new Map();
  for (const f of labelFiles)
    for (const r of JSON.parse(fs.readFileSync(f)).labels)
      labels.set([r.library, r.clip, r.rig || ''].join('|'), r);
  const records = [],
    internals = new Map(),
    exact = new Map(),
    rigCache = new Map(),
    verification = [];
  let done = 0;
  for (const lib of cat.animations) {
    if (done >= limit) break;
    const role =
      sport === 'football'
        ? lib.role === 'body'
          ? 'player'
          : lib.role
        : lib.rig === 'staff'
          ? 'staff'
          : 'player';
    const model =
      role === 'hands'
        ? null
        : sport === 'football'
          ? cat.defaultModels[role === 'player' ? 'high' : role]
          : cat.defaultModels[role === 'player' ? 'player' : 'coach'];
    let checkedLibrary = false;
    const fileNames = [...new Set(lib.clips.map((c) => c.file))];
    for (const file of fileNames) {
      if (done >= limit) break;
      const glb = readGlb(path.join(assetRoot, sport, file)),
        skeleton = skeletonKey(glb.doc),
        animations = new Map(glb.doc.animations.map((a) => [a.name, a]));
      const compatibility =
        role === 'hands'
          ? sport + ':' + glb.doc.nodes[0].name
          : sport + ':' + (role === 'staff' ? 'staff' : role);
      const rigKey = model || file;
      if (!rigCache.has(rigKey))
        rigCache.set(
          rigKey,
          makeRig(model ? readGlb(path.join(assetRoot, sport, model)).doc : glb.doc),
        );
      const rig = rigCache.get(rigKey),
        map = landmarks(sport, role, rig);
      assert(map.travel && Object.keys(map.points).length >= 2);
      for (const entry of lib.clips.filter((x) => x.file === file)) {
        if (done >= limit) break;
        const a = animations.get(entry.clip);
        assert(a);
        const label = labels.get([lib.id, entry.clip, lib.rig || ''].join('|'));
        assert(label);
        const tracks = tracksFor(glb, a),
          key = [sport, lib.id, lib.rig || role, entry.clip].join('/'),
          hash = sha(compatibility + '|' + skeleton + '|' + exactKey(skeleton, tracks));
        const extras = a.extras || {},
          lastKey = Math.max(...tracks.map((t) => t.times.at(-1))),
          duration = entry.duration;
        assert(Number.isFinite(duration) && duration >= lastKey - 1e-5);
        const events = extras.events || [];
        const measured = measure(rig, map, tracks, duration);
        if (!checkedLibrary) {
          verification.push({
            library: lib.id,
            role,
            model: model || 'attachment-animation-skeleton',
            ...verifyMixer(rig, map, tracks, duration, measured),
          });
          checkedLibrary = true;
        }
        const row = {
          key,
          library: lib.id,
          role,
          rig: lib.rig || glb.doc.nodes[0].name,
          compatibility,
          file,
          clip: entry.clip,
          measurementModel: model || null,
          description: {
            name: label.name,
            category: label.category,
            confidence: label.confidence,
            tags: label.tags || [],
          },
          durationSeconds: duration,
          lastKeySeconds: lastKey,
          loop: typeof extras.loop === 'boolean' ? extras.loop : null,
          nominalSampleRate: extras.fps || extras.nominalTicksPerSecond || null,
          events,
          additionalMetadata: Object.fromEntries(
            Object.entries(extras).filter(
              ([k]) => !['events', 'duration', 'loop', 'fps', 'nominalTicksPerSecond'].includes(k),
            ),
          ),
          trackMetadata: {
            channels: tracks.length,
            paths: count(tracks.map((t) => t.path)),
            interpolation: count(tracks.map((t) => t.interpolation)),
            keyCounts: quantiles(tracks.map((t) => t.times.length)),
          },
          unboundTrackTargets: [
            ...new Set(tracks.filter((t) => !rig.byName.has(t.node)).map((t) => t.node)),
          ],
          constantSkeletalTracks: constantTracks(tracks),
          measurements: measured.metrics,
          signals: [],
        };
        row.signals = signals(
          sport,
          lib,
          label,
          events,
          measured.metrics,
          row.constantSkeletalTracks,
        );
        records.push(row);
        internals.set(key, {
          signature: measured.signature,
          trajectory: measured.trajectory,
          quaternions: measured.quaternions,
          pointNames: measured.pointNames,
        });
        if (!exact.has(hash)) exact.set(hash, []);
        exact.get(hash).push(row);
        done++;
      }
    }
    console.log(sport, lib.id, role, 'measured', done);
  }
  const exactGroups = [];
  for (const rows of exact.values()) {
    const id = 'exact-' + String(exactGroups.length + 1).padStart(4, '0'),
      representative = rows[0].key;
    exactGroups.push({ id, representative, members: rows.map((r) => r.key) });
    for (const r of rows) r.exactMotion = { group: id, representative, members: rows.length };
  }
  console.log(sport, 'comparing', exactGroups.length, 'exact representatives');
  const near = nearPairs(records, internals),
    summary = summarize(records, near, verification);
  const result = {
    sport,
    scope:
      'Descriptions, metadata and computed motion; no new visual confirmation or clip removal.',
    settings,
    measurementBasis: {
      units: 'metres after existing model hierarchy and scale',
      upAxis: 'Y',
      rig: 'Compatible high-detail model for bodies; own skeleton for hand attachments',
      heading:
        'Anatomical shoulder line projected onto the horizontal plane; heading coverage is reported',
      footWindows:
        'Low height relative to each foot minimum within this clip plus low world speed; not verified ground contact',
      similarity:
        'Nine normalized-time samples, root-relative landmarks, joint orientations and root trajectory; conservative representative-centered candidate groups',
    },
    summary,
    exactMotionGroups: exactGroups,
    similarMotionGroups: near.groups,
    clips: records,
  };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, sport + '.json'), JSON.stringify(tidy(result)) + '\n');
  return tidy(summary);
}
function selfTest() {
  const doc = {
    nodes: [
      { name: 'root', scale: [2, 2, 2], children: [1] },
      { name: 'hand', translation: [1, 0, 0] },
    ],
  };
  const rig = makeRig(doc);
  const track = new THREE.VectorKeyframeTrack('root.position', [0, 1], [0, 0, 0, 0, 0, 2]);
  const tracks = [{ node: 'root', property: 'position', track }];
  const run = evaluator(rig, { hand: rig.byName.get('hand') }, rig.byName.get('root'), tracks);
  assert.deepEqual(run(0.5).hand.toArray(), [2, 0, 1]);
  const q = new THREE.QuaternionKeyframeTrack('root.quaternion', [0, 1], [0, 0, 0, 1, 0, 1, 0, 0]);
  rig.reset();
  const pose = evaluator(rig, { hand: rig.byName.get('hand') }, rig.byName.get('root'), [
    { node: 'root', property: 'quaternion', track: q },
  ])(0.5);
  assert(Math.abs(pose.hand.x) < 1e-6 && Math.abs(pose.hand.z + 2) < 1e-6);
  console.log('Synthetic scale, translation and quaternion interpolation checks passed');
}
export { readGlb, makeRig, landmarks, heading, relative, tracksFor, evaluator };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  selfTest();
  if (!process.argv.includes('--self-test')) {
    const summaries = {};
    for (const sport of sports) summaries[sport] = buildSport(sport);
    fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summaries, null, 2) + '\n');
    console.log(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(summaries).map(([s, v]) => [
            s,
            { exports: v.exports, roles: v.roles, similarity: v.similarity },
          ]),
        ),
      ),
    );
  }
}
