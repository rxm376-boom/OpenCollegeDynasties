#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readGlb, makeRig, landmarks, heading, relative } from './asset-motion-inventory.mjs';
const repo = fileURLToPath(new URL('..', import.meta.url)),
  folder = path.join(repo, 'docs/animation-inventory'),
  assets = path.join(repo, 'public/assets/players');
const result = {
  scope:
    'No visual confirmation; metadata coverage, numerical invariants and standard GLTFLoader/AnimationMixer playback.',
  sports: {},
  standardLoaderCases: [],
};
for (const sport of ['football', 'basketball']) {
  const d = JSON.parse(fs.readFileSync(path.join(folder, sport + '.json'))),
    cat = JSON.parse(fs.readFileSync(path.join(assets, sport, 'catalog.json')));
  const expected = new Set(
    cat.animations.flatMap((lib) =>
      lib.clips.map((c) =>
        [sport, lib.id, lib.rig || (lib.role === 'body' ? 'player' : lib.role), c.clip].join('/'),
      ),
    ),
  );
  const byKey = new Map(d.clips.map((r) => [r.key, r]));
  assert.equal(byKey.size, d.clips.length);
  assert.deepEqual(new Set(byKey.keys()), expected);
  const exactMembers = new Set();
  let samples = 0;
  for (const group of d.exactMotionGroups) {
    assert(group.members.includes(group.representative));
    for (const key of group.members) {
      assert(!exactMembers.has(key));
      exactMembers.add(key);
      const row = byKey.get(key);
      assert(row);
      assert.equal(row.exactMotion.group, group.id);
      assert.equal(row.exactMotion.representative, group.representative);
      assert.equal(row.exactMotion.members, group.members.length);
    }
  }
  assert.deepEqual(exactMembers, expected);
  for (const row of d.clips) {
    const m = row.measurements;
    assert.equal(row.unboundTrackTargets.length, 0);
    assert(row.description.name);
    assert(Number.isFinite(row.durationSeconds) && row.durationSeconds > 0);
    assert(m.sampleCount >= 2);
    samples += m.sampleCount;
    assert(m.horizontalTravel.pathLengthM >= 0);
    assert(m.horizontalTravel.pathLengthM + 2e-6 >= m.horizontalTravel.netDisplacementM);
    assert(
      Math.abs(
        m.horizontalTravel.meanSpeedMps - m.horizontalTravel.pathLengthM / row.durationSeconds,
      ) < 1e-3,
    );
    for (const stats of Object.values(m.landmarks))
      for (const field of ['start', 'end', 'minimum', 'maximum'])
        assert(stats[field].length === 3 && stats[field].every(Number.isFinite));
    for (const [name, v] of Object.entries(m.endpointPose.start)) {
      assert.equal(v.length, 3);
      assert(m.endpointPose.end[name]);
    }
    for (const candidate of row.similarMotionCandidates) assert(byKey.has(candidate.key));
  }
  for (const group of d.similarMotionGroups) {
    const anchor = byKey.get(group.representative);
    assert(group.members.some((r) => r.key === anchor.key));
    for (const member of group.members) {
      const r = byKey.get(member.key);
      assert.equal(r.compatibility, anchor.compatibility);
      assert(member.poseRmsM <= d.settings.nearMotion.poseRmsM + 1e-6);
      assert(member.maxLandmarkRmsM <= d.settings.nearMotion.maxLandmarkRmsM + 1e-6);
      assert(member.trajectoryRmsM <= d.settings.nearMotion.trajectoryRmsM + 1e-6);
      assert(member.maxJointAngleDegrees <= d.settings.nearMotion.maxJointAngleDegrees + 1e-6);
    }
  }
  for (const check of d.summary.measurementVerification) {
    const r = d.clips.find((r) => r.library === check.library && r.role === check.role),
      raw = fs.readFileSync(path.join(assets, sport, r.file));
    const gltf = await new GLTFLoader().parseAsync(
      raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
      '',
    );
    const clip = gltf.animations.find((a) => a.name === r.clip);
    assert(clip);
    const rig = makeRig(readGlb(path.join(assets, sport, r.measurementModel || r.file)).doc),
      map = landmarks(sport, r.role, rig);
    const mixer = new THREE.AnimationMixer(rig.root),
      action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    let maxError = 0,
      origin,
      initialYaw;
    // Reconstruct the unrounded sample times from the catalog. The JSON report
    // rounds numbers to six decimals, which can shift fast motions by micrometres.
    const entry = cat.animations
      .find(
        (lib) =>
          lib.id === r.library &&
          (sport === 'football' || lib.rig === (r.role === 'staff' ? 'staff' : 'player')),
      )
      .clips.find((c) => c.clip === r.clip);
    const times = r.measurements.trajectorySamples.timesSeconds.map(
      (_, i, a) => (entry.duration * i) / (a.length - 1),
    );
    for (let i = 0; i < times.length; i++) {
      mixer.setTime(times[i]);
      rig.root.updateMatrixWorld(true);
      const points = Object.fromEntries(
        Object.entries(map.points).map(([name, n]) => [
          name,
          new THREE.Vector3().setFromMatrixPosition(n.matrixWorld),
        ]),
      );
      const root = new THREE.Vector3().setFromMatrixPosition(map.travel.matrixWorld);
      if (i === 0) {
        origin = root.clone();
        initialYaw = heading(points) ?? 0;
      }
      const trajectory = relative(root, origin, initialYaw),
        want = new THREE.Vector3().fromArray(
          r.measurements.trajectorySamples.positionsInInitialBodyFrameM[i],
        );
      maxError = Math.max(maxError, trajectory.distanceTo(want));
      if (i === 0 || i === times.length - 1)
        for (const [name, p] of Object.entries(points)) {
          const desired = r.measurements.landmarks[name][i === 0 ? 'start' : 'end'];
          maxError = Math.max(maxError, p.distanceTo(new THREE.Vector3().fromArray(desired)));
        }
    }
    assert(maxError < 5e-6, 'Standard loader mismatch ' + r.key + ': ' + maxError);
    mixer.stopAllAction();
    mixer.uncacheRoot(rig.root);
    result.standardLoaderCases.push({
      sport,
      library: r.library,
      role: r.role,
      key: r.key,
      maxWorldPositionErrorM: maxError,
    });
  }
  result.sports[sport] = {
    exports: d.clips.length,
    exactMotionGroups: d.exactMotionGroups.length,
    similarMotionGroups: d.similarMotionGroups.length,
    measuredSamples: samples,
    allClipKeysPresent: true,
    allTracksBoundToMeasurementRig: true,
  };
}
result.passed = true;
fs.writeFileSync(path.join(folder, 'verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      passed: true,
      sports: result.sports,
      standardLoaderCases: result.standardLoaderCases.length,
      maxStandardLoaderPositionErrorM: Math.max(
        ...result.standardLoaderCases.map((r) => r.maxWorldPositionErrorM),
      ),
    },
    null,
    2,
  ),
);
