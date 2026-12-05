#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { AnimationClip, AnimationMixer, LoopOnce, Vector3 } from 'three';
import { heading, readGlb, relative, tracksFor } from './asset-motion-inventory.mjs';
import { openReviewModel } from './motion-review-geometry.mjs';

const base = new URL('../', import.meta.url);
const dir = 'docs/gameplay-motion-library/';
const assets = 'public/assets/players/';
const read = (path) => JSON.parse(fs.readFileSync(new URL(path, base)));
const round = (x) => Number(x.toFixed(4));
const vector = (point) => point.toArray().map(round);
const horizontal = (point) => Math.hypot(point.x, point.z);
const axes = ['left', 'right'];
const defaultFile = {
  football: 'models/high.glb',
  basketball: 'models/player-high.glb',
};

function openSport(sport) {
  const entries = new Map(read(dir + sport + '.json').entries.map((entry) => [entry.key, entry]));
  const actions = read(dir + sport + '-natural-actions.json').actions;
  const models = new Map();
  const clips = new Map();
  const reviews = new Map();
  let loaded;
  let loadedFile;
  return {
    sport,
    actions,
    entries,
    model(role, file = defaultFile[sport]) {
      const key = role + '/' + file;
      if (!models.has(key))
        models.set(key, openReviewModel(sport, role, new URL(assets + sport + '/' + file, base)));
      return models.get(key);
    },
    clip(key) {
      if (clips.has(key)) return clips.get(key);
      const entry = entries.get(key);
      assert(entry, 'Fit refers to an unknown clip ' + key);
      if (loadedFile !== entry.file) {
        loadedFile = entry.file;
        loaded = readGlb(new URL(assets + sport + '/' + entry.file, base));
      }
      const animation = loaded.doc.animations.find((take) => take.name === entry.clip);
      assert(animation, key);
      const tracks = tracksFor(loaded, animation);
      const clip = new AnimationClip(
        entry.clip,
        -1,
        tracks.map((track) => track.track),
      );
      assert(Math.abs(clip.duration - entry.seconds) < 0.001, 'Mismatched clip duration ' + key);
      clips.set(key, { entry, clip, tracks });
      return clips.get(key);
    },
    trial(fit) {
      const { id, file } = fit;
      if (!reviews.has(file)) {
        const source = read(dir + file);
        reviews.set(file, new Map((source.trials ?? source.cases).map((item) => [item.id, item])));
      }
      const trial = reviews.get(file).get(id);
      assert(trial, 'Fit refers to an unknown trial ' + id);
      return trial;
    },
  };
}

function openPlayback(source, model, { size = 1, yaw = 0, offset = [0, 0, 0], morph } = {}) {
  const rig = model;
  rig.reset();
  rig.root.position.fromArray(offset);
  rig.root.rotation.set(0, yaw, 0);
  rig.root.scale.setScalar(size);
  const unbound = source.tracks
    .filter((track) => !rig.byName.has(track.node))
    .map((track) => track.node);
  assert(!unbound.length, source.entry.key + ' has unbound animation tracks: ' + unbound.join(' '));
  const mixer = new AnimationMixer(rig.root);
  const action = mixer.clipAction(source.clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  let seconds = 0;
  return {
    next(time) {
      assert(time >= seconds, 'Playback sample clocks must advance');
      mixer.update(time - seconds);
      seconds = time;
      rig.root.updateMatrixWorld(true);
      const pose = Object.fromEntries(
        Object.entries(rig.points).map(([key, node]) => [
          key,
          node.getWorldPosition(new Vector3()),
        ]),
      );
      for (const side of axes) pose[side + 'Sole'] = rig.foot(side, morph);
      return pose;
    },
    close() {
      mixer.stopAllAction();
      mixer.uncacheRoot(rig.root);
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.set(0, 0, 0);
      rig.root.scale.setScalar(1);
    },
  };
}

function timeline(source, model, hz, transform) {
  const playing = openPlayback(source, model, transform);
  try {
    const frames = [];
    const checkpoint = new Set();
    const ticks = Math.floor(source.clip.duration * hz + 0.000001);
    for (let i = 0; i <= ticks; i++) {
      const seconds = Math.min(source.clip.duration, i / hz);
      frames.push({ seconds, ...playing.next(seconds) });
      if (i % (hz / 30) === 0) checkpoint.add(frames.length - 1);
    }
    if (frames.at(-1).seconds < source.clip.duration - 0.000001) {
      frames.push({ seconds: source.clip.duration, ...playing.next(source.clip.duration) });
    }
    checkpoint.add(frames.length - 1);
    return { frames, checkpoints: frames.filter((_, i) => checkpoint.has(i)) };
  } finally {
    playing.close();
  }
}

function atTimes(source, model, times, transform) {
  const playing = openPlayback(source, model, transform);
  try {
    return times.map((time) => playing.next(Math.min(source.clip.duration, Math.max(0, time))));
  } finally {
    playing.close();
  }
}

function validateClock(reference, frames) {
  assert.equal(reference.length, frames.length);
  let maximum = 0;
  for (let i = 0; i < frames.length; i++) {
    const previous = reference[i];
    const frame = frames[i];
    assert(Math.abs(previous.seconds - frame.seconds) < 0.000001);
    for (const [key, point] of Object.entries(frame)) {
      if (key === 'seconds') continue;
      assert(point.toArray().every(Number.isFinite), key);
      maximum = Math.max(maximum, point.distanceTo(previous[key]));
    }
  }
  return maximum;
}

function plantWindows(frames, floor) {
  const result = [];
  for (const side of axes) {
    let first = null;
    let last = null;
    for (const frame of frames) {
      const sole = frame[side + 'Sole'];
      if (
        sole.y < floor + 0.057 &&
        sole.y >= floor - 0.085 &&
        (!last || Math.abs(sole.y - last[side + 'Sole'].y) < 0.024)
      ) {
        first ??= frame;
        last = frame;
        continue;
      }
      if (first && last.seconds - first.seconds >= 0.067) result.push({ side, first, last });
      first = null;
      last = null;
    }
    if (first && last.seconds - first.seconds >= 0.067) result.push({ side, first, last });
  }
  return result;
}

function supportCurves(frames, windows, initialHeading, groundSpeed) {
  const candidates = [];
  for (const window of windows) {
    const { side, first, last } = window;
    const key = side + 'Sole';
    const foot = frames
      .filter(({ seconds }) => seconds >= first && seconds <= last)
      .map((frame) => {
        const point = relative(frame[key], frames[0][key], initialHeading);
        point.z -= frame.seconds * groundSpeed;
        return { seconds: frame.seconds, point };
      });
    for (let a = 0; a + 6 < foot.length; a++) {
      for (let b = a + 6; b < Math.min(a + 14, foot.length); b++) {
        const samples = foot.slice(a, b + 1);
        const average = samples
          .reduce((point, sample) => point.add(sample.point), new Vector3())
          .multiplyScalar(1 / samples.length)
          .setY(0);
        const offsets = samples.map(({ seconds, point }) => [
          seconds,
          average.clone().sub(point).setY(0),
        ]);
        const adjustment = Math.max(...offsets.map(([, offset]) => horizontal(offset)));
        if (adjustment > 0.17 || adjustment < 0.012) continue;
        const from = foot[a].seconds;
        const to = foot[b].seconds;
        candidates.push({
          side,
          from,
          to,
          offsets,
          adjustment,
          score: to - from - 0.53 * adjustment,
        });
      }
    }
  }
  const resolved = [];
  for (const c of candidates.sort((a, b) => b.score - a.score)) {
    if (resolved.some((p) => c.from < p.to + 0.06 && c.to > p.from - 0.06)) continue;
    resolved.push(c);
  }
  return resolved
    .sort((a, b) => a.from - b.from)
    .map(({ side, from, to, offsets, adjustment }) => ({
      foot: side,
      pinnedWindowSeconds: [round(from), round(to)],
      blendInOutSeconds: 0.03,
      largestCorrectionM: round(adjustment),
      rootOffsetsInEntryFacingFrame: offsets.map(([seconds, offset]) => [
        round(seconds),
        ...vector(offset),
      ]),
    }));
}

function inspectFeet(frames, floor, motion) {
  const lowest = Math.min(...frames.flatMap((frame) => axes.map((side) => frame[side + 'Sole'].y)));
  const startHeading = heading(frames[0]) ?? 0;
  const inPlace = motion?.travel === 'external';
  const windows = plantWindows(frames, floor).map(({ side, first, last }) => {
    const movement = relative(last[side + 'Sole'], first[side + 'Sole'], startHeading);
    const seconds = last.seconds - first.seconds;
    return { side, first: first.seconds, last: last.seconds, movement, seconds };
  });
  const speedSamples = windows
    .map(({ movement, seconds }) => movement.z / seconds)
    .sort((a, b) => a - b);
  const estimatedSpeed = speedSamples[Math.floor(speedSamples.length / 2)];
  const extSpeed = motion?.reviewedGroundSpeedMps ?? motion?.estimatedForwardGroundSpeedMps;
  const worst = (speed = 0) =>
    Math.max(
      0,
      ...windows.map(({ movement, seconds }) =>
        Math.hypot(movement.x, movement.z - seconds * speed),
      ),
    );
  const best =
    Number.isFinite(estimatedSpeed) &&
    estimatedSpeed > 0.2 &&
    (extSpeed === undefined || worst(estimatedSpeed) < worst(extSpeed)) &&
    worst(estimatedSpeed) < worst()
      ? estimatedSpeed
      : null;
  const activeSpeed = inPlace && Number.isFinite(extSpeed) ? extSpeed : 0;
  const stablePlants = [];
  for (const window of windows) {
    const { side, first, last } = window;
    let support;
    let end;
    for (const frame of frames.filter((pose) => pose.seconds >= first && pose.seconds <= last)) {
      if (!support) support = frame;
      const drift = relative(frame[side + 'Sole'], support[side + 'Sole'], startHeading);
      drift.z -= (frame.seconds - support.seconds) * activeSpeed;
      if (horizontal(drift) <= 0.06) {
        end = frame;
        continue;
      }
      if (end && end.seconds - support.seconds >= 0.09)
        stablePlants.push([side, round(support.seconds), round(end.seconds)]);
      support = frame;
      end = frame;
    }
    if (support && end && end.seconds - support.seconds >= 0.09)
      stablePlants.push([side, round(support.seconds), round(end.seconds)]);
  }
  return {
    lowestSoleRelativeToStandingFloorM: round(lowest - floor),
    supportWindows: windows.map(({ side, first, last, movement }) => [
      side,
      round(first),
      round(last),
      vector(movement),
    ]),
    stablePlantWindowsWithin6cm: stablePlants,
    largestUnsupportedTranslationDuringLowSoleWindowM: round(worst()),
    footLockCurves: supportCurves(frames, windows, startHeading, activeSpeed),
    ...(inPlace
      ? {
          currentGroundSpeedMps: extSpeed ?? null,
          driftAfterCurrentCompensationM: Number.isFinite(extSpeed) ? round(worst(extSpeed)) : null,
          candidateGroundSpeedMps: best === null ? null : round(best),
          driftAfterCandidateCompensationM: best === null ? null : round(worst(best)),
        }
      : {}),
  };
}

function inspectJoins(chosen, catalog, rig, floor) {
  const m = chosen.measurements;
  const joins = m?.joins ?? (chosen.kind === 'join' ? [m] : []);
  return joins.map((join, i) => {
    const a = catalog.clip(chosen.clips[i]);
    const b = catalog.clip(chosen.clips[i + 1]);
    function estimate(exit, entry, transform) {
      const [before] = atTimes(a, rig, [exit]);
      const [after] = atTimes(b, rig, [entry], transform);
      const differences = axes.map((side) => {
        const foot = side + 'Sole';
        return {
          side,
          gap: before[foot].clone().sub(after[foot]),
          nearFloor:
            Math.max(before[foot].y, after[foot].y) <= floor + 0.095 &&
            Math.min(before[foot].y, after[foot].y) >= floor - 0.075,
        };
      });
      const grounded = differences.filter(
        (shift) => shift.nearFloor && Math.abs(shift.gap.y) < 0.063,
      );
      const pin = grounded.length
        ? grounded
            .reduce((sum, d) => sum.add(d.gap), new Vector3())
            .multiplyScalar(1 / grounded.length)
            .setY(0)
        : null;
      const corrected = pin && horizontal(pin) <= 0.16;
      return {
        sampleSeconds: [round(exit), round(entry)],
        shoeSeam: differences.map(({ side, gap, nearFloor }) => ({
          side,
          displacementM: vector(gap),
          nearFloor,
        })),
        ...(corrected
          ? {
              footAlignedRootOffsetM: vector(new Vector3().fromArray(transform.offset).add(pin)),
              yawRadians: round(transform.yaw),
              residualSeamM: round(Math.max(...grounded.map((foot) => foot.gap.distanceTo(pin)))),
            }
          : {}),
        status: corrected
          ? 'support-aligned'
          : grounded.length
            ? 'blend-required'
            : 'airborne-or-step-through',
      };
    }
    const result = estimate(join.exitSeconds, join.entrySeconds, {
      yaw: join.incomingYawOffsetRadians ?? join.yawOffsetRadians,
      offset: join.incomingRootOffsetM ?? join.rootOffsetM,
    });
    // When a grounded join misses the shoe, search nearby clip times before increasing the blend.
    if (result.status !== 'blend-required' || chosen.kind !== 'route') {
      return { from: a.entry.key, into: b.entry.key, ...result };
    }
    const samePose = [
      'head',
      'leftHand',
      'rightHand',
      'leftKnee',
      'rightKnee',
      'leftFoot',
      'rightFoot',
    ];
    const options = [];
    for (const exitDelta of [-0.08, -0.04, 0, 0.04, 0.08])
      for (const entryDelta of [-0.06, -0.03, 0, 0.03, 0.06]) {
        const exit = join.exitSeconds + exitDelta;
        const entry = join.entrySeconds + entryDelta;
        if (exit <= 0 || exit > a.clip.duration || entry < 0 || entry >= b.clip.duration) continue;
        const [first] = atTimes(a, rig, [exit]);
        const [second] = atTimes(b, rig, [entry]);
        const yaw = (heading(first) ?? 0) - (heading(second) ?? 0);
        const offset = first.pelvis.clone().sub(rotate(second.pelvis, yaw));
        const gap = Math.sqrt(
          samePose.reduce(
            (sum, key) => sum + first[key].distanceToSquared(yawPoint(second[key], yaw, offset)),
            0,
          ) / samePose.length,
        );
        if (gap > 0.16) continue;
        const test = estimate(exit, entry, { yaw, offset: offset.toArray() });
        if (test.status !== 'support-aligned' || test.residualSeamM > 0.07) continue;
        options.push({ ...test, retimedPoseRmsM: round(gap) });
      }
    options.sort(
      (a, b) =>
        a.residualSeamM + a.retimedPoseRmsM * 0.3 - b.residualSeamM - b.retimedPoseRmsM * 0.3,
    );
    if (options.length)
      return {
        from: a.entry.key,
        into: b.entry.key,
        ...options[0],
        status: 'support-retimed',
        originalSampleSeconds: result.sampleSeconds,
      };
    return { from: a.entry.key, into: b.entry.key, ...result };
  });
}

function referencedClips(trial) {
  return [
    ...new Set(
      trial.clips ?? [
        ...(trial.participants ?? []).map(({ key }) => key),
        ...(trial.recoveryKeys ?? []),
      ],
    ),
  ];
}

const landmark = (pose, name) =>
  ({
    chest: pose.leftShoulder.clone().lerp(pose.rightShoulder, 0.5),
    leftGrip: pose.leftBallGrip ?? pose.leftHand,
    rightGrip: pose.rightBallGrip ?? pose.rightHand,
  })[name] ?? pose[name];

function rotate(point, yaw) {
  return point.clone().applyAxisAngle(new Vector3(0, 1, 0), yaw);
}

const yawPoint = (point, yaw, offset) => rotate(point, yaw).add(offset);
export { openSport, atTimes, landmark };

function inspectSport(sport) {
  const catalog = openSport(sport);
  const past = new Map();
  const player = catalog.model('player');
  const idle = catalog.actions.find((action) => action.id === 'movement.idle');
  const floorFrames = timeline(catalog.clip(idle.candidateKeys[0]), player, 60).frames;
  const standingFloor = Math.min(
    ...floorFrames.flatMap((pose) => axes.map((side) => pose[side + 'Sole'].y)),
  );
  const checks = [];
  for (const action of catalog.actions) {
    const chosen = catalog.trial(action.fits[0]);
    const clips = referencedClips(chosen);
    assert(clips.length, action.id + ' has no clip to play');
    const role = action.role;
    const modelFile = chosen.model ?? defaultFile[sport];
    const rig = catalog.model(role, modelFile);
    const evidence = [];
    for (const key of clips) {
      const source = catalog.clip(key);
      const cacheKey = modelFile + '/' + key;
      if (!past.has(cacheKey)) {
        const first = timeline(source, rig, 30);
        const second = timeline(source, rig, 60);
        const third = timeline(source, rig, 120);
        const drift = Math.max(
          validateClock(first.checkpoints, second.checkpoints),
          validateClock(first.checkpoints, third.checkpoints),
        );
        assert(drift < 0.0001, key + ' differs at shared playback times by ' + drift);
        past.set(cacheKey, { frames: second.frames, drift, seconds: source.clip.duration });
      }
      const played = past.get(cacheKey);
      const footAudit =
        role === 'player' &&
        (/^(movement|route|off-ball|coverage)\./.test(action.id) ||
          ['landing', 'pivot'].includes(chosen.kind));
      evidence.push({
        key,
        seconds: round(played.seconds),
        sharedClockPoseDifferenceM: round(played.drift),
        ...(footAudit
          ? { feet: inspectFeet(played.frames, standingFloor, chosen.measurements) }
          : {}),
      });
    }
    const joins = inspectJoins(chosen, catalog, rig, standingFloor);
    checks.push({
      action: action.id,
      fit: chosen.id,
      role,
      clips: evidence,
      ...(joins.length ? { joins } : {}),
    });
  }
  return {
    method:
      'The selected clip tracks run through Three.js AnimationMixer at authored speed. Poses are compared at shared timestamps for 30, 60 and 120 clock updates per second. Low-soled windows follow sampled skin vertices in the visible shoe geometry. They are geometric leads for support, with intentional pivots and toe-offs reviewed separately.',
    sport,
    footRig: {
      model: defaultFile[sport],
      standingFloorM: round(standingFloor),
      ...player.soleSamples,
    },
    actionCount: checks.length,
    distinctClipAndModelChecks: past.size,
    checks,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  for (const sport of ['football', 'basketball']) {
    const payload = inspectSport(sport);
    if (process.argv.includes('--write')) {
      fs.writeFileSync(
        new URL(dir + sport + '-playback-review.json', base),
        JSON.stringify(payload, null, 2) + '\n',
      );
    }
    console.log(
      sport,
      payload.actionCount,
      'actions',
      payload.distinctClipAndModelChecks,
      'clip/model pairs',
      payload.footRig,
    );
  }
}
