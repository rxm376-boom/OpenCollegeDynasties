import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { cameraAt, makeSequenceActor } from './playback.mjs';

const width = 960;
const height = 540;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(width, height);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#263442');
scene.add(new THREE.HemisphereLight('#ffffff', '#828d9a', 2.28));
const sun = new THREE.DirectionalLight('#fff7e7', 2.14);
sun.position.set(3, 9, 4);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 120);
const loader = new GLTFLoader();
const files = new Map();
const load = (url) => {
  if (!files.has(url)) files.set(url, loader.loadAsync(url));
  return files.get(url);
};
const assets = '/assets/';
let present;
let raf;
const v3 = (p) => new THREE.Vector3().fromArray(p);
const field = (group, definition) => {
  const football = definition.sport === 'football';
  const colors = football
    ? { ground: 0x365346, line: 0x9eb4a3 }
    : { ground: 0xb08e66, line: 0xe8dec9 };
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(65, 65),
    new THREE.MeshStandardMaterial({ color: colors.ground, roughness: 0.9 }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.008;
  group.add(plane);
  const paths = [];
  const line = (x, z, u, v) => paths.push(x, 0.004, z, u, 0.004, v);
  if (football) {
    for (let z = -25; z <= 25; z += 4.572) {
      line(-20, z, 20, z);
      for (const x of [-5.7, 5.7]) line(x, z, x, z + 0.33);
    }
  } else {
    for (const x of [-8, 8]) line(x, -12, x, 16);
    for (const z of [-10, 5, 14]) line(-8, z, 8, z);
    const court = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(
        Array.from(
          { length: 48 },
          (_, i) =>
            new THREE.Vector3(
              Math.cos((i * Math.PI) / 24) * 1.75,
              0.005,
              3.5 + Math.sin((i * Math.PI) / 24) * 1.75,
            ),
        ),
      ),
      new THREE.LineBasicMaterial({ color: colors.line }),
    );
    group.add(court);
  }
  group.add(
    new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute(paths, 3),
      ),
      new THREE.LineBasicMaterial({ color: colors.line, transparent: true, opacity: 0.75 }),
    ),
  );
  if (definition.bench) {
    const {
      positionXZ: [x, z],
      heightM: h,
      widthM: w,
      depthM: d,
      facing,
    } = definition.bench;
    const seat = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0x657485, roughness: 0.82 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), material);
    top.position.y = h - 0.04;
    seat.add(top);
    for (const sign of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, h - 0.08, 0.33), material);
      leg.position.set(sign * (w / 2 - 0.17), (h - 0.08) / 2, 0);
      seat.add(leg);
    }
    seat.position.set(x, 0, z);
    seat.rotation.y = facing;
    group.add(seat);
  }
};
function equip(team, model, materials) {
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.frustumCulled = false;
    if (part.userData.defaultVisible === false) part.visible = false;
    const tint = (material) => {
      if (!/torso|hips|buni|bsho|helm/i.test(material.name ?? '')) return material;
      const key = team + material.uuid;
      if (!materials.has(key)) {
        const copy = material.clone();
        copy.color.lerp(new THREE.Color(team === 'home' ? 0x424d82 : 0x8b5142), 0.5);
        copy.roughness = 0.79;
        materials.set(key, copy);
      }
      return materials.get(key);
    };
    part.material = Array.isArray(part.material) ? part.material.map(tint) : tint(part.material);
  });
}

async function prepare(id) {
  cancelAnimationFrame(raf);
  if (present) scene.remove(present.group);
  const definition = await (await fetch(assets + 'sequences/' + id + '.json')).json();
  const url = (file) => assets + definition.sport + '/' + file;
  const sources = new Map();
  const jobs = [
    ...new Set(definition.actors.flatMap((a) => [a.model, ...a.segments.map((s) => s.file)])),
  ];
  await Promise.all(jobs.map(async (file) => sources.set(file, await load(url(file)))));
  const group = new THREE.Group();
  const materials = new Map();
  field(group, definition);
  const actors = definition.actors.map((a) => {
    const model = clone(sources.get(a.model).scene);
    equip(a.team, model, materials);
    const player = makeSequenceActor(definition.sport, a, model, (s) =>
      sources.get(s.file).animations.find((clip) => clip.name === s.clip),
    );
    group.add(player.wrapper);
    return { id: a.id, ...player };
  });
  scene.add(group);
  present = { definition, group, actors };
  draw(0);
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
  return {
    id,
    duration: definition.durationSeconds,
    actors: actors.length,
    beats: definition.beats,
  };
}
function draw(seconds) {
  if (!present) throw new Error('Load a staged sequence first');
  const { definition, actors } = present;
  const time = Math.max(0, Math.min(definition.durationSeconds, seconds));
  const pose = actors.map((a) => {
    const frame = a.setTime(time);
    return { id: a.id, cue: frame.cue, position: frame.position.toArray() };
  });
  const shot = cameraAt(definition.camera, time);
  camera.position.fromArray(shot.position);
  camera.lookAt(v3(shot.lookAt));
  camera.fov = shot.fov;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  return { time, actors: pose };
}
function sample(seconds) {
  const result = draw(seconds);
  return { ...result, jpeg: renderer.domElement.toDataURL('image/jpeg', 0.89).split(',')[1] };
}
const play = () =>
  new Promise((resolve) => {
    cancelAnimationFrame(raf);
    let start;
    let frames = 0;
    const next = (stamp) => {
      start ??= stamp;
      const elapsed = (stamp - start) / 1000;
      draw(elapsed);
      frames++;
      if (elapsed < present.definition.durationSeconds) raf = requestAnimationFrame(next);
      else resolve({ seconds: present.definition.durationSeconds, frames });
    };
    raf = requestAnimationFrame(next);
  });
window.stagedSequence = { prepare, draw, sample, play };
const query = new URLSearchParams(location.search);
if (query.has('sequence')) {
  await prepare(query.get('sequence'));
  if (query.get('play') !== '0') await play();
}
