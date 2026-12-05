#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationClip, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readGlb, tracksFor } from '../asset-motion-inventory.mjs';
import { openReviewModel } from '../motion-review-geometry.mjs';
import { cameraAt, makeSequenceActor } from './playback.mjs';

const assets = fileURLToPath(new URL('../../public/assets/players/', import.meta.url));
const sequenceDir = path.join(assets, 'sequences');
const reportFile = new URL(
  '../../docs/gameplay-motion-library/staged-sequence-checks.json',
  import.meta.url,
);
const read = (file) => JSON.parse(fs.readFileSync(file));
const round = (v) => Number(v.toFixed(4));
const hz = 24;
const minSeparation = 0.63;
const clips = new Map();
const banks = new Map();
function bank(sport, file) {
  const id = sport + '/' + file;
  if (!banks.has(id)) banks.set(id, readGlb(path.resolve(assets, sport, file)));
  return banks.get(id);
}
function clip(sport, segment) {
  const id = sport + '/' + segment.file + '/' + segment.clip;
  if (clips.has(id)) return clips.get(id);
  const source = bank(sport, segment.file);
  const a = source.doc.animations.find((row) => row.name === segment.clip);
  assert(a, segment.key);
  const cooked = new AnimationClip(
    a.name,
    -1,
    tracksFor(source, a).map(({ track }) => track),
  );
  clips.set(id, cooked);
  return cooked;
}

function checkDefinition(spec) {
  const { sport, actors, durationSeconds } = spec;
  assert(actors.length > 0);
  assert(spec.camera[0].seconds === 0);
  const output = {
    id: spec.id,
    sport,
    actors: actors.length,
    seconds: durationSeconds,
    beats: spec.beats,
  };
  if (spec.nominalPlayers) {
    for (const [i, team] of ['home', 'away'].entries())
      assert.equal(actors.filter((a) => a.team === team).length, spec.nominalPlayers[i]);
  }
  const actual = actors.map((a) => {
    let clock = 0;
    for (const stage of a.segments) {
      assert(Math.abs(stage.clock - clock) < 0.001, 'Stage gap for ' + a.id);
      assert(stage.seconds > 0 && stage.blendSeconds >= 0 && stage.blendSeconds <= stage.seconds);
      assert(stage.fromXZ.every(Number.isFinite) && stage.toXZ.every(Number.isFinite));
      const [from, to] = stage.clipSeconds;
      assert(from >= 0 && to >= from && to <= clip(sport, stage).duration + 0.0001, stage.key);
      clock += stage.seconds;
    }
    assert(Math.abs(clock - durationSeconds) < 0.002, 'Actor timeline mismatch for ' + a.id);
    const rig = openReviewModel(sport, 'player', path.join(assets, sport, a.model));
    const animation = makeSequenceActor(sport, a, rig.root, (s) => clip(sport, s));
    return { definition: a, rig, animation };
  });
  let worstStep = 0;
  let nearest;
  let lowestSole = Infinity;
  let last;
  const closePairs = new Map();
  for (let i = 0; i <= Math.ceil(durationSeconds * hz); i++) {
    const t = Math.min(i / hz, durationSeconds);
    const shot = cameraAt(spec.camera, t);
    assert(Object.values(shot).flat().every(Number.isFinite));
    const legs = [];
    const frames = actual.map(({ animation, rig, definition }) => {
      const frame = animation.setTime(t);
      assert(frame.position.toArray().every(Number.isFinite), definition.id);
      const feet = ['left', 'right'].map((side) => rig.foot(side));
      lowestSole = Math.min(lowestSole, ...feet.map((p) => p.y));
      if (frame.cue === 'seated-hold')
        legs.push({
          soles: feet.map((p) => p.y),
          seat: frame.position.y - spec.bench.heightM,
        });
      return { ...frame, id: definition.id };
    });
    if (last)
      for (const [k, p] of frames.entries()) {
        const jump = p.position.distanceTo(last[k].position);
        worstStep = Math.max(worstStep, jump);
      }
    last = frames;
    if (legs.length) {
      output.benchHeightM = spec.bench.heightM;
      output.seatedPelvisAboveSeatM = round(legs[0].seat);
      assert(legs[0].seat > 0.07 && legs[0].seat < 0.24, 'Seated pelvis is apart from the seat');
      const feetAtSeat = Math.max(...legs[0].soles.map(Math.abs));
      output.maximumSoleOffsetWhileSeatedM = Math.max(
        output.maximumSoleOffsetWhileSeatedM ?? 0,
        round(feetAtSeat),
      );
      assert(feetAtSeat < 0.105, 'Seated feet are offset from the floor');
    }
    for (let x = 0; x < frames.length; x++)
      for (let y = x + 1; y < frames.length; y++) {
        const a = frames[x],
          b = frames[y];
        const distance = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
        const anchor = {
          actors: [a.id, b.id],
          cues: [a.cue, b.cue],
          time: round(t),
          distance: round(distance),
        };
        if (!nearest || distance < nearest.distance) nearest = anchor;
        if (distance < minSeparation) {
          const key = a.id + '|' + b.id;
          if (distance < (closePairs.get(key)?.distance ?? Infinity)) closePairs.set(key, anchor);
        }
      }
  }
  const finalCue =
    spec.layout === 'bench-aisle'
      ? 'hold-at-sideline'
      : spec.id === 'football-between-plays'
        ? 'next-play-ready'
        : 'lineup-reveal';
  assert(
    last.every((p) => p.cue === finalCue),
    spec.id + ' did not end in the staged pose',
  );
  const shot = cameraAt(spec.camera, durationSeconds);
  const camera = new PerspectiveCamera(shot.fov, 16 / 9, 0.05, 120);
  camera.position.fromArray(shot.position);
  camera.lookAt(new Vector3().fromArray(shot.lookAt));
  camera.updateMatrixWorld(true);
  output.actorsInFinalFrame = actual.filter(({ rig }) => {
    const points = [
      rig.points.head.getWorldPosition(new Vector3()),
      rig.foot('left'),
      rig.foot('right'),
    ];
    return points.every((point) =>
      point
        .project(camera)
        .toArray()
        .every((axis) => Math.abs(axis) < 1),
    );
  }).length;
  const out = {
    ...output,
    sampleHz: hz,
    nearestActorPath: nearest ?? null,
    maximumRootStepM: round(worstStep),
    lowestSoleY: round(lowestSole),
    closePairs: [...closePairs.values()].sort((a, b) => a.distance - b.distance),
  };
  return out;
}

const manifest = read(path.join(sequenceDir, 'catalog.json'));
const measurements = manifest.sequences.map(({ file }) =>
  checkDefinition(read(path.join(sequenceDir, file))),
);
const bytes = fs.readFileSync(path.join(sequenceDir, 'football-bench.glb'));
const generated = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  '',
);
assert.deepEqual(
  generated.animations.map((a) => a.name),
  ['bench-sit', 'bench-rise'],
);
for (const report of measurements)
  console.log(
    report.id,
    report.nearestActorPath,
    report.closePairs,
    report.maximumRootStepM,
    report.lowestSoleY,
    report.seatedPelvisAboveSeatM ?? '',
  );
if (process.argv.includes('--strict')) {
  for (const report of measurements) {
    assert(!report.closePairs.length, report.id + ' has intersecting root paths');
    assert(report.maximumRootStepM <= 0.27, report.id + ' has a discontinuous root placement');
    assert(report.lowestSoleY >= -0.14, report.id + ' has a foot below the tolerance');
    assert.equal(
      report.actorsInFinalFrame,
      report.actors,
      report.id + ' has actors outside the final frame',
    );
  }
}
if (process.argv.includes('--write')) {
  fs.writeFileSync(reportFile, JSON.stringify({ measurements }, null, 2) + '\n');
}
