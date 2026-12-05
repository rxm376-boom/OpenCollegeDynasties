import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(480, 400);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#263642');
scene.add(new THREE.HemisphereLight(0xffffff, 0x69717c, 2.3));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(3, 8, 5);
scene.add(sun);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(30, 24),
  new THREE.MeshStandardMaterial({ color: 0xbfa47b, roughness: 0.9 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.002;
scene.add(ground);
const lines = [];
for (let x = -12; x <= 12; x++) lines.push(x, 0.003, -12, x, 0.003, 12);
for (let z = -12; z <= 12; z++) lines.push(-15, 0.003, z, 15, 0.003, z);
const grid = new THREE.LineSegments(
  new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)),
  new THREE.LineBasicMaterial({ color: 0xa18e70, transparent: true, opacity: 0.6 }),
);
scene.add(grid);
const courtLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints(
    [
      [-2.45, 0.01, 7],
      [2.45, 0.01, 7],
      [2.45, 0.01, 1.2],
      [-2.45, 0.01, 1.2],
      [-2.45, 0.01, 7],
    ].map((a) => new THREE.Vector3(...a)),
  ),
  new THREE.LineBasicMaterial({ color: 0xffffff }),
);
scene.add(courtLine);
const rim = new THREE.Mesh(
  new THREE.TorusGeometry(0.225, 0.018, 8, 48),
  new THREE.MeshStandardMaterial({ color: 0xff6420 }),
);
rim.rotation.x = Math.PI / 2;
rim.position.set(0, 3.05, 7);
scene.add(rim);
const backboard = new THREE.Mesh(
  new THREE.BoxGeometry(1.8, 1.05, 0.04),
  new THREE.MeshStandardMaterial({ color: 0xc5d6d9, transparent: true, opacity: 0.5 }),
);
backboard.position.set(0, 3.55, 7.35);
scene.add(backboard);
const camera = new THREE.PerspectiveCamera(38, 480 / 400, 0.01, 100);
const loader = new GLTFLoader(),
  cache = new Map();
async function load(url) {
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
  return cache.get(url);
}
const catalog = await (await fetch('/assets/basketball/catalog.json')).json();
const original = (await load('/assets/basketball/' + catalog.defaultModels.player)).scene;
function actor() {
  const model = clone(original),
    wrapper = new THREE.Group();
  wrapper.add(model);
  scene.add(wrapper);
  model.traverse((n) => {
    if (n.isMesh) {
      n.frustumCulled = false;
      const mats = Array.isArray(n.material) ? n.material : [n.material];
      for (const m of mats) {
        m.roughness = 0.85;
        m.metalness = 0;
      }
    }
  });
  return { model, wrapper, mixer: new THREE.AnimationMixer(model) };
}
function bounds(model) {
  const box = new THREE.Box3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.skeleton.update();
      o.computeBoundingBox();
      box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
    } else if (o.isMesh) {
      o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
    }
  });
  return box;
}
const calibration = actor(),
  restBounds = bounds(calibration.model),
  groundOffset = -restBounds.min.y;
scene.remove(calibration.wrapper);
function ball(color, wireframe = false) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 20, 12),
    new THREE.MeshStandardMaterial({
      color,
      wireframe,
      transparent: wireframe,
      opacity: wireframe ? 0.65 : 1,
      roughness: 0.85,
    }),
  );
  scene.add(m);
  return m;
}
const leftGhost = ball(0x15df9a, true),
  rightGhost = ball(0x77b9ff, true),
  basketball = ball(0xde7e21);
basketball.visible = false;
const prefix = 'basketball_player_Hips_';
function point(model, name) {
  return model.getObjectByName(prefix + name).getWorldPosition(new THREE.Vector3());
}
function setCamera(root, view) {
  const target = new THREE.Vector3(root.x, 1.25, root.z),
    offset =
      view === 'side'
        ? new THREE.Vector3(5.7, 1.3, 0.1)
        : view === 'rear'
          ? new THREE.Vector3(-3, 1.4, -5.3)
          : new THREE.Vector3(3, 1.4, 5.3);
  camera.position.copy(target).add(offset);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
}
let current = null;
async function prepare(spec) {
  if (current?.key === spec.key) return current;
  if (current) {
    scene.remove(current.wrapper);
    current.mixer.stopAllAction();
    current.mixer.uncacheRoot(current.model);
  }
  const [sport, library, rig, name] = spec.key.split('/');
  if (sport !== 'basketball' || rig !== 'player') throw Error('Basketball player clip required');
  const bank = catalog.animations.find((a) => a.id === library && a.rig === 'player'),
    entry = bank.clips.find((c) => c.clip === name);
  const gltf = await load('/assets/basketball/' + entry.file),
    clip = gltf.animations.find((c) => c.name === name);
  current = { ...actor(), key: spec.key, entry, clip };
  current.wrapper.position.y = groundOffset;
  const action = current.mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  current.action = action;
  return current;
}
async function pose(spec) {
  if (sequence) for (const actor of sequence.actors) actor.wrapper.visible = false;
  renderer.setSize(480, 400);
  camera.aspect = 480 / 400;
  camera.fov = 38;
  const a = await prepare(spec);
  a.action.paused = false;
  a.action.enabled = true;
  a.mixer.setTime(spec.time || 0);
  a.wrapper.updateMatrixWorld(true);
  const hips = point(a.model, 'Hips');
  leftGhost.visible = rightGhost.visible = (spec.ball || 'markers') === 'markers';
  leftGhost.position.copy(point(a.model, 'LHandBallSnap'));
  rightGhost.position.copy(point(a.model, 'RHandBallSnap'));
  basketball.visible = ['left', 'right', 'both'].includes(spec.ball);
  if (spec.ball === 'left') basketball.position.copy(leftGhost.position);
  if (spec.ball === 'right') basketball.position.copy(rightGhost.position);
  if (spec.ball === 'both')
    basketball.position.copy(leftGhost.position).add(rightGhost.position).multiplyScalar(0.5);
  setCamera(hips, spec.view || 'front');
  renderer.render(scene, camera);
  return { actor: a, hips };
}
window.renderFrame = async (spec) => {
  const { actor: a } = await pose(spec);
  return {
    jpeg: renderer.domElement.toDataURL('image/jpeg', 0.85).split(',')[1],
    duration: a.clip.duration,
    groundOffsetM: groundOffset,
  };
};
window.review = async (spec) => {
  const a = await prepare(spec);
  const duration = a.clip.duration,
    times = spec.times || [0, 0.18, 0.38, 0.58, 0.78, 1].map((f) => f * duration),
    sheet = document.createElement('canvas');
  sheet.width = 480 * times.length;
  sheet.height = 860;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#15202a';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = 'white';
  ctx.font = '20px sans-serif';
  ctx.fillText(
    spec.key + ' | ' + duration.toFixed(3) + 's | grip references: green left / blue right',
    12,
    25,
  );
  const samples = [];
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < times.length; i++) {
      const view = row ? 'side' : 'front';
      await pose({ ...spec, time: times[i], view });
      ctx.drawImage(renderer.domElement, i * 480, 35 + row * 410);
      ctx.fillStyle = 'white';
      ctx.fillText(view + ' t=' + times[i].toFixed(3), i * 480 + 8, 35 + row * 410 + 390);
      if (!row)
        samples.push({
          time: times[i],
          hips: point(a.model, 'Hips').toArray(),
          leftHand: point(a.model, 'LHand').toArray(),
          rightHand: point(a.model, 'RHand').toArray(),
          leftGrip: point(a.model, 'LHandBallSnap').toArray(),
          rightGrip: point(a.model, 'RHandBallSnap').toArray(),
          leftFoot: point(a.model, 'LFoot').toArray(),
          rightFoot: point(a.model, 'RFoot').toArray(),
        });
    }
  return {
    key: spec.key,
    duration,
    nominalDuration: a.entry.duration,
    groundOffsetM: groundOffset,
    samples,
    jpeg: sheet.toDataURL('image/jpeg', 0.82).split(',')[1],
  };
};
window.ready = true;

// This is an authored asset-review timeline, not a gameplay simulation.
const lerp = (a, b, t) => a + (b - a) * t,
  smooth = (t) => t * t * (3 - 2 * t);
function snapshot(a) {
  return {
    position: a.wrapper.position.clone(),
    rotation: a.wrapper.quaternion.clone(),
    nodes: [
      ...(function* walk(n) {
        yield n;
        for (const c of n.children) yield* walk(c);
      })(a.model),
    ].map((n) => ({ node: n, p: n.position.clone(), q: n.quaternion.clone(), s: n.scale.clone() })),
  };
}
function restoreSnapshot(a, s) {
  a.wrapper.position.copy(s.position);
  a.wrapper.quaternion.copy(s.rotation);
  for (const n of s.nodes) {
    n.node.position.copy(n.p);
    n.node.quaternion.copy(n.q);
    n.node.scale.copy(n.s);
  }
  a.wrapper.updateMatrixWorld(true);
}
function blendSnapshots(a, from, to, t) {
  a.wrapper.position.copy(from.position).lerp(to.position, t);
  a.wrapper.quaternion.copy(from.rotation).slerp(to.rotation, t);
  for (let i = 0; i < from.nodes.length; i++) {
    const f = from.nodes[i],
      d = to.nodes[i];
    f.node.position.copy(f.p).lerp(d.p, t);
    f.node.quaternion.copy(f.q).slerp(d.q, t);
    f.node.scale.copy(f.s).lerp(d.s, t);
  }
  a.wrapper.updateMatrixWorld(true);
}
function bodyHeading(model) {
  const right = point(model, 'RArm').sub(point(model, 'LArm'));
  return Math.atan2(-right.z, right.x);
}
const landmarkKeys = [
  'Head',
  'LArm',
  'RArm',
  'LForearm',
  'RForearm',
  'LHand',
  'RHand',
  'LShin',
  'RShin',
  'LFoot',
  'RFoot',
];
function worldPose(a) {
  return Object.fromEntries(landmarkKeys.map((k) => [k, point(a.model, k)]));
}
function difference(from, to) {
  const keys = Object.keys(from);
  return {
    rmsM: Math.sqrt(keys.reduce((s, k) => s + from[k].distanceToSquared(to[k]), 0) / keys.length),
    maximumM: Math.max(...keys.map((k) => from[k].distanceTo(to[k]))),
    leftFootM: from.LFoot.distanceTo(to.LFoot),
    rightFootM: from.RFoot.distanceTo(to.RFoot),
  };
}
async function sequenceActor(def, startTime) {
  const a = actor();
  a.clips = new Map();
  a.timeline = [];
  a.definition = def;
  for (const segment of def.segments) {
    if (a.clips.has(segment.key)) continue;
    const [, library, , name] = segment.key.split('/'),
      lib = catalog.animations.find((l) => l.id === library && l.rig === 'player'),
      entry = lib.clips.find((c) => c.clip === name),
      g = await load('/assets/basketball/' + entry.file);
    a.clips.set(
      segment.key,
      g.animations.find((c) => c.name === name),
    );
  }
  a.bindings = new Map(
    [...a.clips].map(([key, clip]) => [
      key,
      clip.tracks.map((track) => {
        const parsed = THREE.PropertyBinding.parseTrackName(track.name),
          node = a.model.getObjectByName(parsed.nodeName);
        if (!node) throw Error('Missing sequence track target ' + track.name);
        return { target: node[parsed.propertyName], interpolant: track.createInterpolant() };
      }),
    ]),
  );
  a.sourcePose = (key, time) => {
    for (const binding of a.bindings.get(key))
      binding.target.fromArray(binding.interpolant.evaluate(time));
    a.wrapper.updateMatrixWorld(true);
  };
  let clock = startTime,
    previous = null,
    previousRoot = null,
    previousHeading = null;
  const joins = [];
  for (const definition of def.segments) {
    const clip = a.clips.get(definition.key),
      from = definition.from || 0,
      to = definition.to ?? clip.duration,
      duration = to - from;
    const segment = { ...definition, from, to, duration, start: clock };
    a.wrapper.position.set(0, groundOffset, 0);
    a.wrapper.quaternion.identity();
    a.sourcePose(segment.key, from);
    const rawRoot = point(a.model, 'Hips'),
      rawHeading = bodyHeading(a.model);
    const yaw = previous ? previousHeading - rawHeading : def.yaw || 0;
    a.wrapper.rotation.y = yaw;
    a.wrapper.updateMatrixWorld(true);
    const rotatedRoot = point(a.model, 'Hips');
    const target = previousRoot
      ? previousRoot.clone()
      : new THREE.Vector3(def.rootXZ[0], rawRoot.y, def.rootXZ[1]);
    if (previousRoot && definition.bridgeDelta)
      target.add(new THREE.Vector3(...definition.bridgeDelta));
    a.wrapper.position.x += target.x - rotatedRoot.x;
    a.wrapper.position.z += target.z - rotatedRoot.z;
    a.wrapper.updateMatrixWorld(true);
    let anchorFoot = definition.anchorFoot;
    if (previous && anchorFoot) {
      if (anchorFoot === 'auto')
        anchorFoot = ['LFoot', 'RFoot'].sort(
          (x, y) =>
            Math.max(previous.pose[x].y, point(a.model, x).y) -
            Math.max(previous.pose[y].y, point(a.model, y).y),
        )[0];
      const delta = previous.pose[anchorFoot].clone().sub(point(a.model, anchorFoot));
      a.wrapper.position.x += delta.x;
      a.wrapper.position.z += delta.z;
      a.wrapper.updateMatrixWorld(true);
    }
    const first = snapshot(a),
      initialRoot = point(a.model, 'Hips'),
      initialPose = worldPose(a);
    segment.basePosition = a.wrapper.position.clone();
    segment.baseQuaternion = a.wrapper.quaternion.clone();
    if (previous) {
      joins.push({
        from: previous.key,
        to: segment.key,
        at: clock,
        sourcePoseDifference: difference(previous.pose, initialPose),
        rootHeightDifferenceM: initialRoot.y - previousRoot.y,
        bridgeSeconds: definition.bridge || 0,
        anchorFoot: anchorFoot || null,
      });
      if (definition.bridge) {
        a.timeline.push({
          type: 'bridge',
          name: 'authored ' + (definition.label || segment.id) + ' transition',
          start: clock,
          duration: definition.bridge,
          from: previous.snapshot,
          to: first,
          anchorFoot,
          anchorPosition: anchorFoot ? previous.pose[anchorFoot].clone() : null,
        });
        clock += definition.bridge;
      }
    }
    segment.start = clock;
    segment.type = 'clip';
    segment.end = clock + duration;
    a.timeline.push(segment);
    a.wrapper.position.copy(segment.basePosition);
    a.wrapper.quaternion.copy(segment.baseQuaternion);
    a.sourcePose(segment.key, to);
    if (segment.externalDelta) a.wrapper.position.add(new THREE.Vector3(...segment.externalDelta));
    a.wrapper.updateMatrixWorld(true);
    previous = { key: segment.key, snapshot: snapshot(a), pose: worldPose(a) };
    previousRoot = point(a.model, 'Hips');
    previousHeading = bodyHeading(a.model);
    clock += duration;
  }
  a.startTime = startTime;
  a.endTime = clock;
  a.joins = joins;
  a.sample = (time) => {
    let s =
      a.timeline.find((s) => time >= s.start && time < s.start + s.duration) ||
      (time < a.startTime ? a.timeline[0] : a.timeline.at(-1));
    const local = THREE.MathUtils.clamp(time - s.start, 0, s.duration);
    if (s.type === 'bridge') {
      blendSnapshots(a, s.from, s.to, smooth(local / s.duration));
      if (s.anchorFoot) {
        const delta = s.anchorPosition.clone().sub(point(a.model, s.anchorFoot));
        a.wrapper.position.x += delta.x;
        a.wrapper.position.z += delta.z;
        a.wrapper.updateMatrixWorld(true);
      }
      fitToFloor(a);
      return s;
    }
    a.wrapper.position.copy(s.basePosition);
    a.wrapper.quaternion.copy(s.baseQuaternion);
    a.sourcePose(s.key, s.from + local);
    if (s.externalDelta)
      a.wrapper.position.addScaledVector(new THREE.Vector3(...s.externalDelta), local / s.duration);
    a.wrapper.updateMatrixWorld(true);
    fitToFloor(a);
    return s;
  };
  return a;
}
let sequence = null;
function grip(a, side) {
  if (side === 'both')
    return point(a.model, 'LHandBallSnap').add(point(a.model, 'RHandBallSnap')).multiplyScalar(0.5);
  return point(a.model, side === 'left' ? 'LHandBallSnap' : 'RHandBallSnap');
}
function ballistic(p0, p1, t, duration) {
  const s = THREE.MathUtils.clamp(t / duration, 0, 1),
    p = p0.clone().lerp(p1, s);
  p.y =
    p0.y + ((p1.y - p0.y + 0.5 * 9.81 * duration * duration) / duration) * t - 0.5 * 9.81 * t * t;
  return p;
}
window.prepareSequence = async (spec) => {
  for (const d of spec.dribbles)
    if (
      ![d.release, d.bounce, d.catch].every(Number.isFinite) ||
      !(d.release < d.bounce && d.bounce < d.catch)
    )
      throw Error('Invalid dribble time markers');
  if (current) {
    scene.remove(current.wrapper);
    current = null;
  }
  if (sequence) for (const a of sequence.actors) scene.remove(a.wrapper);
  const A = await sequenceActor(spec.actors[0], 0);
  const pass = A.timeline.find((s) => s.id === 'pass'),
    release = pass.start + spec.passReleaseLocal;
  const B = await sequenceActor(spec.actors[1], release + spec.passFlightSeconds);
  const shot = B.timeline.find((s) => s.id === 'shot-extension'),
    shotRelease = shot.start + spec.shotReleaseLocal;
  const data = {
    spec,
    actors: [A, B],
    A,
    B,
    passRelease: release,
    catchTime: B.startTime,
    shotRelease,
    duration: Math.max(A.endTime, B.endTime),
    pass,
    shot,
    joins: [...A.joins, ...B.joins],
  };
  sequence = data;
  courtLine.rotation.y = -Math.PI / 2;
  courtLine.position.x = 2.5;
  rim.position.fromArray(spec.rim);
  backboard.position.set(spec.rim[0] - 0.35, 3.55, spec.rim[2]);
  backboard.rotation.y = Math.PI / 2;
  leftGhost.visible = rightGhost.visible = false;
  basketball.visible = true;
  // Cache points at the authored ball-state boundaries.
  const at = (a, t, side) => {
    a.sample(t);
    return grip(a, side);
  };
  data.passStart = at(A, release, spec.passHand || 'right');
  data.passTarget = at(B, B.startTime, 'both');
  data.passBounce = data.passStart
    .clone()
    .lerp(data.passTarget, spec.passBounceSeconds / spec.passFlightSeconds);
  data.passBounce.y = 0.12;
  data.shotStart = at(B, shotRelease, 'right');
  data.rim = new THREE.Vector3(...spec.rim);
  data.gatherStart = A.timeline.find((s) => s.id === 'gather').start;
  data.dribbles = spec.dribbles.map((d) => {
    const p0 = at(A, d.release, 'right'),
      p1 = at(A, d.catch, d.final ? 'both' : 'right'),
      bounce = p0.clone().lerp(p1, (d.bounce - d.release) / (d.catch - d.release));
    bounce.y = 0.12;
    return { ...d, p0, p1, bouncePosition: bounce };
  });
  data.ballPosition = (time) => {
    if (time < release) {
      for (const d of data.dribbles) {
        if (time >= d.release && time <= d.bounce)
          return ballistic(d.p0, d.bouncePosition, time - d.release, d.bounce - d.release);
        if (time > d.bounce && time <= d.catch)
          return ballistic(d.bouncePosition, d.p1, time - d.bounce, d.catch - d.bounce);
      }
      A.sample(time);
      if (time < data.gatherStart) return grip(A, 'right');
      if (spec.passHand === 'both') return grip(A, 'both');
      if (time < pass.start + 0.1) return grip(A, 'both');
      if (time < pass.start + 0.2)
        return grip(A, 'both').lerp(grip(A, 'right'), smooth((time - pass.start - 0.1) / 0.1));
      return grip(A, 'right');
    }
    if (time < B.startTime) {
      const elapsed = time - release;
      if (!spec.passBounceSeconds)
        return ballistic(data.passStart, data.passTarget, elapsed, spec.passFlightSeconds);
      if (elapsed < spec.passBounceSeconds)
        return ballistic(data.passStart, data.passBounce, elapsed, spec.passBounceSeconds);
      return ballistic(
        data.passBounce,
        data.passTarget,
        elapsed - spec.passBounceSeconds,
        spec.passFlightSeconds - spec.passBounceSeconds,
      );
    }
    if (time < shotRelease) {
      B.sample(time);
      if (time < shot.start + 0.08) return grip(B, 'both');
      return grip(B, 'both').lerp(
        grip(B, 'right'),
        smooth(
          THREE.MathUtils.clamp((time - shot.start - 0.08) / (spec.shotReleaseLocal - 0.08), 0, 1),
        ),
      );
    }
    const elapsed = time - shotRelease;
    if (elapsed <= spec.shotFlightSeconds)
      return ballistic(data.shotStart, data.rim, elapsed, spec.shotFlightSeconds);
    const after = elapsed - spec.shotFlightSeconds,
      p = data.rim.clone();
    p.x -= Math.min(after, 0.5) * 0.9;
    p.y = Math.max(0.12, 3.05 - 4 * after - 0.5 * 9.81 * after * after);
    return p;
  };
  return {
    duration: data.duration,
    passRelease: release,
    catchTime: B.startTime,
    shotRelease,
    joins: data.joins,
    timelines: [
      A.timeline.map((s) => ({
        id: s.id || s.name,
        type: s.type,
        start: s.start,
        duration: s.duration,
        key: s.key,
      })),
      B.timeline.map((s) => ({
        id: s.id || s.name,
        type: s.type,
        start: s.start,
        duration: s.duration,
        key: s.key,
      })),
    ],
    groundOffsetM: groundOffset,
  };
};
window.sequenceFrame = async (spec) => {
  if (!sequence) throw Error('Prepare a sequence first');
  const t = spec.time;
  const [A, B] = sequence.actors;
  A.wrapper.visible = B.wrapper.visible = true;
  const stageA = A.sample(t),
    stageB = B.sample(t);
  const p = sequence.ballPosition(t);
  A.sample(t);
  B.sample(t);
  basketball.position.copy(p);
  leftGhost.visible = rightGhost.visible = false;
  renderer.setSize(960, 540);
  camera.aspect = 960 / 540;
  camera.fov = 43;
  if (spec.view === 'contact') {
    const active = t < sequence.catchTime - 0.1 ? A : B;
    const root = point(active.model, 'Hips');
    camera.position
      .copy(new THREE.Vector3(root.x, 1.2, root.z))
      .add(new THREE.Vector3(active === B ? -4 : 4, 1.4, 3.5));
    camera.lookAt(root.x, 1.2, root.z);
  } else {
    camera.position.set(0.8, 5.8, 12);
    camera.lookAt(-0.8, 1.1, 0);
  }
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  if (spec.capture === false) return { time: t };
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 580;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#14232c';
  ctx.fillRect(0, 0, 960, 580);
  ctx.drawImage(renderer.domElement, 0, 0);
  ctx.fillStyle = 'white';
  ctx.font = '17px sans-serif';
  ctx.fillText(
    'Basketball asset sequence | ' + t.toFixed(3) + 's | authored ball timing / blends',
    12,
    560,
  );
  return {
    jpeg: canvas.toDataURL('image/jpeg', 0.85).split(',')[1],
    time: t,
    ball: p.toArray(),
    stageA: stageA.id || stageA.name,
    stageB: stageB.id || stageB.name,
    leftFootA: point(A.model, 'LFoot').toArray(),
    rightFootA: point(A.model, 'RFoot').toArray(),
    leftFootB: point(B.model, 'LFoot').toArray(),
    rightFootB: point(B.model, 'RFoot').toArray(),
  };
};
function shoeMinimumY(a) {
  let minimum = Infinity;
  a.model.traverse((o) => {
    if (o.isSkinnedMesh && /Shoe/.test(o.name)) {
      o.skeleton.update();
      o.computeBoundingBox();
      minimum = Math.min(minimum, o.boundingBox.clone().applyMatrix4(o.matrixWorld).min.y);
    }
  });
  return minimum;
}
function fitToFloor(a) {
  const minimum = shoeMinimumY(a);
  a.groundLiftM = Math.max(0, -minimum);
  if (a.groundLiftM) {
    a.wrapper.position.y += a.groundLiftM;
    a.wrapper.updateMatrixWorld(true);
  }
}
window.sequenceState = (time) => {
  const [A, B] = sequence.actors;
  A.sample(time);
  B.sample(time);
  const ball = sequence.ballPosition(time);
  A.sample(time);
  B.sample(time);
  return {
    time,
    ball: ball.toArray(),
    A: Object.fromEntries(Object.entries(worldPose(A)).map(([k, v]) => [k, v.toArray()])),
    B: Object.fromEntries(Object.entries(worldPose(B)).map(([k, v]) => [k, v.toArray()])),
    shoeMinimumA: shoeMinimumY(A),
    shoeMinimumB: shoeMinimumY(B),
    groundLiftA: A.groundLiftM || 0,
    groundLiftB: B.groundLiftM || 0,
  };
};
window.checkSequence = () => {
  const dense = [];
  for (let i = 0; i <= Math.ceil(sequence.duration * 60); i++)
    dense.push(window.sequenceState(Math.min(sequence.duration, i / 60)));
  const boundaries = [...sequence.A.timeline, ...sequence.B.timeline].flatMap((s) => [
    s.start,
    s.start + s.duration,
  ]);
  const ballBoundaries = [
    ...sequence.dribbles.flatMap((d) => [d.release, d.bounce, d.catch]),
    sequence.passRelease,
    sequence.catchTime,
    sequence.shotRelease,
    sequence.shotRelease + sequence.spec.shotFlightSeconds,
  ];
  const checks = [];
  for (const t of [...new Set([...boundaries, ...ballBoundaries])].filter(
    (t) => t > 0 && t < sequence.duration,
  )) {
    const a = window.sequenceState(t - 1e-6),
      b = window.sequenceState(t + 1e-6);
    const delta = (x, y) =>
      new THREE.Vector3().fromArray(x).distanceTo(new THREE.Vector3().fromArray(y));
    checks.push({
      time: t,
      ballPositionDifferenceM: delta(a.ball, b.ball),
      maximumLandmarkDifferenceM: Math.max(
        ...['A', 'B'].flatMap((actor) =>
          Object.keys(a[actor]).map((k) => delta(a[actor][k], b[actor][k])),
        ),
      ),
    });
  }
  return {
    samples: dense.length,
    maximumGroundLiftM_A: Math.max(...dense.map((s) => s.groundLiftA)),
    maximumGroundLiftM_B: Math.max(...dense.map((s) => s.groundLiftB)),
    dribbleBounces: sequence.dribbles.map((d) => ({
      time: d.bounce,
      ballCenterY: sequence.ballPosition(d.bounce).y,
    })),
    minimumBallCenterY: Math.min(...dense.map((s) => s.ball[1])),
    minimumShoeY_A: Math.min(...dense.map((s) => s.shoeMinimumA)),
    minimumShoeY_B: Math.min(...dense.map((s) => s.shoeMinimumB)),
    maximumBoundaryBallDifferenceM: Math.max(...checks.map((c) => c.ballPositionDifferenceM)),
    maximumBoundaryLandmarkDifferenceM: Math.max(
      ...checks.map((c) => c.maximumLandmarkDifferenceM),
    ),
    boundaries: checks,
  };
};
const options = new URLSearchParams(location.search);
if (options.has('sequence')) {
  const spec = await (await fetch('/docs/basketball-visual-review/sequence.json')).json();
  const plan = await window.prepareSequence(spec);
  let start = performance.now(),
    offset = 0,
    paused = false;
  const rate = Number(options.get('rate') || 1);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      offset = paused
        ? offset
        : (((performance.now() - start) / 1000) * rate + offset) % plan.duration;
      start = performance.now();
      paused = !paused;
    }
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      e.preventDefault();
      offset = paused
        ? offset
        : (((performance.now() - start) / 1000) * rate + offset) % plan.duration;
      paused = true;
      offset = THREE.MathUtils.clamp(
        offset + (e.code === 'ArrowRight' ? 1 : -1) / 60,
        0,
        plan.duration,
      );
    }
    if (e.key === 'r') {
      offset = 0;
      start = performance.now();
    }
  });
  function frame() {
    const time = paused
      ? offset
      : (((performance.now() - start) / 1000) * rate + offset) % plan.duration;
    window.reviewPlaybackTime = time;
    window.sequenceFrame({ time, view: options.get('view'), capture: false });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
