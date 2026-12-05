import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readGlb, makeRig, landmarks, heading } from '../asset-motion-inventory.mjs';
const repo = fileURLToPath(new URL('../..', import.meta.url)),
  assets = path.join(repo, 'public/assets/players/basketball');
const job = JSON.parse(fs.readFileSync(process.argv[2])),
  catalog = JSON.parse(fs.readFileSync(path.join(assets, 'catalog.json'))),
  cache = new Map(),
  result = {};
for (const key of job.keys) {
  const [, library, , name] = key.split('/'),
    entry = catalog.animations
      .find((a) => a.id === library && a.rig === 'player')
      .clips.find((c) => c.clip === name);
  if (!cache.has(entry.file)) {
    const raw = fs.readFileSync(path.join(assets, entry.file));
    cache.set(
      entry.file,
      await new GLTFLoader().parseAsync(
        raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
        '',
      ),
    );
  }
  const clip = cache.get(entry.file).animations.find((a) => a.name === name),
    rig = makeRig(readGlb(path.join(assets, catalog.defaultModels.player)).doc),
    map = landmarks('basketball', 'player', rig),
    mixer = new THREE.AnimationMixer(rig.root),
    action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const n = Math.ceil(clip.duration * 60),
    frames = [];
  for (let i = 0; i <= n; i++) {
    const time = (clip.duration * i) / n;
    action.paused = false;
    action.enabled = true;
    mixer.setTime(time);
    rig.root.updateMatrixWorld(true);
    const points = Object.fromEntries(
        Object.entries(map.points).map(([k, node]) => [
          k,
          node.getWorldPosition(new THREE.Vector3()),
        ]),
      ),
      root = points.pelvis,
      yaw = heading(points) || 0,
      inv = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
    const pose = Object.fromEntries(
      Object.entries(points).map(([k, v]) => [
        k,
        v
          .clone()
          .sub(new THREE.Vector3(root.x, 0, root.z))
          .applyQuaternion(inv)
          .toArray(),
      ]),
    );
    frames.push({
      time,
      root: root.toArray(),
      heading: yaw,
      positions: Object.fromEntries(Object.entries(points).map(([k, v]) => [k, v.toArray()])),
      pose,
    });
  }
  result[key] = { duration: clip.duration, frames };
  mixer.stopAllAction();
  mixer.uncacheRoot(rig.root);
}
fs.writeFileSync(job.output, JSON.stringify(result) + '\n');
console.log('Measured', Object.keys(result).length, 'clips');
