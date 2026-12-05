#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluator,
  heading,
  landmarks,
  makeRig,
  readGlb,
  relative,
  tracksFor,
} from './asset-motion-inventory.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const destination = path.join(root, 'docs/gameplay-motion-library');
const sampleHz = 45;
const sampleLimit = 180;
const round = (value) => Number(value.toFixed(5));

function range(samples, measure) {
  const values = samples.map((sample) => ({ time: sample.time, value: measure(sample) }));
  const min = values.reduce((a, b) => (a.value <= b.value ? a : b));
  const max = values.reduce((a, b) => (a.value >= b.value ? a : b));
  return { min: [round(min.time), round(min.value)], max: [round(max.time), round(max.value)] };
}

function handTiming(samples) {
  const curl = (sample) => {
    const { wrist, thumb, index, middle, ring, pinky } = sample.pose;
    return [thumb, index, middle, ring, pinky].reduce((sum, p) => sum + p.distanceTo(wrist), 0) / 5;
  };
  return { meanFingerDistanceFromWristM: range(samples, curl) };
}

function bodyTiming(samples) {
  const lowAnkle = (p) => Math.min(p.leftFoot.y, p.rightFoot.y);
  const baseline = Math.min(...samples.map(({ pose }) => lowAnkle(pose)));
  const jointFor = (p, side) => p[`${side}BallGrip`] ?? p[`${side}Hand`];
  return {
    pelvisHeightAboveAnkleMinimumM: range(samples, ({ pose }) => pose.pelvis.y - baseline),
    lowAnkleHeightAboveMinimumM: range(samples, ({ pose }) => lowAnkle(pose) - baseline),
    handSpreadM: range(samples, ({ pose }) => pose.leftHand.distanceTo(pose.rightHand)),
    hands: Object.fromEntries(
      ['left', 'right'].map((side) => {
        return [
          side,
          {
            heightAbovePelvisM: range(
              samples,
              ({ pose }) => jointFor(pose, side).y - pose.pelvis.y,
            ),
            heightAboveAnkleMinimumM: range(
              samples,
              ({ pose }) => jointFor(pose, side).y - baseline,
            ),
            ...(samples.every(({ yaw }) => yaw !== null)
              ? {
                  forwardFromPelvisM: range(samples, ({ pose, yaw }) => {
                    return -relative(jointFor(pose, side), pose.pelvis, yaw).z;
                  }),
                }
              : {}),
          },
        ];
      }),
    ),
  };
}

for (const sport of ['basketball', 'football']) {
  const assetFolder = path.join(root, 'public/assets/players', sport);
  const source = path.join(root, 'docs/animation-inventory', `${sport}.json`);
  const { clips } = JSON.parse(fs.readFileSync(source, 'utf8'));
  const representatives = clips.filter((clip) => clip.key === clip.exactMotion.representative);
  const byFile = Map.groupBy(representatives, (clip) => clip.file);
  const rigs = new Map();
  const entries = {};
  for (const [file, group] of byFile) {
    const bank = readGlb(path.join(assetFolder, file));
    const animations = new Map(bank.doc.animations.map((clip) => [clip.name, clip]));
    for (const clip of group) {
      const rigFile = clip.measurementModel ?? file;
      if (!rigs.has(rigFile)) {
        rigs.set(
          rigFile,
          makeRig(clip.measurementModel ? readGlb(path.join(assetFolder, rigFile)).doc : bank.doc),
        );
      }
      const rig = rigs.get(rigFile);
      rig.reset();
      const map = landmarks(sport, clip.role, rig);
      const animation = animations.get(clip.clip);
      const sample = evaluator(rig, map.points, map.travel, tracksFor(bank, animation));
      const count = clip.constantSkeletalTracks
        ? 1
        : Math.min(sampleLimit, Math.ceil(clip.durationSeconds * sampleHz) + 1);
      const samples = Array.from({ length: count }, (_, i) => {
        const time = count > 1 ? (clip.durationSeconds * i) / (count - 1) : 0;
        const pose = sample(time);
        return { time, pose, yaw: heading(pose) };
      });
      entries[clip.exactMotion.group] = {
        representative: clip.key,
        sampleCount: count,
        ...(clip.role === 'hands' ? handTiming(samples) : bodyTiming(samples)),
      };
    }
  }
  console.log(sport, Object.keys(entries).length, 'sampled exact groups');
  const out = path.join(destination, `${sport}-motion-timing.json`);
  const fields = Object.entries(entries).map(
    ([key, entry]) => `  ${JSON.stringify(key)}: ${JSON.stringify(entry)}`,
  );
  fs.writeFileSync(out, `{\n${fields.join(',\n')}\n}\n`);
}
