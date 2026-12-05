#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  evaluator,
  heading,
  landmarks,
  makeRig,
  readGlb,
  relative,
  tracksFor,
} from './asset-motion-inventory.mjs';
import { footballFitPlans, basketballFitPlans } from './natural-motion-fit-plans.mjs';

const fromRepo = (path) => new URL('../' + path, import.meta.url);
const read = (path) => JSON.parse(fs.readFileSync(fromRepo(path)));
const round = (x) => Number(x.toFixed(4));
const vec = (v) => v.toArray().map(round);
const horizontal = (v) => Math.hypot(v.x, v.z);
const center = (left, right) => left.clone().lerp(right, 0.5);

function openPlayer(sport) {
  const directory = fromRepo('public/assets/players/' + sport + '/');
  const model = new URL(
    sport === 'football' ? 'models/high.glb' : 'models/player-high.glb',
    directory,
  );
  const rig = makeRig(readGlb(model).doc);
  const joints = landmarks(sport, 'player', rig);
  rig.root.updateMatrixWorld(true);
  const head = joints.points.head;
  const headRotation = head.getWorldQuaternion(rig.root.quaternion.clone());
  const right = joints.points.rightShoulder
    .getWorldPosition(rig.root.position.clone())
    .sub(joints.points.leftShoulder.getWorldPosition(rig.root.position.clone()))
    .setY(0)
    .normalize();
  const lookInHeadFrame = right
    .clone()
    .set(right.z, 0, -right.x)
    .applyQuaternion(headRotation.invert());
  const { clips } = read('docs/animation-inventory/' + sport + '.json');
  const byKey = new Map(clips.map((clip) => [clip.key, clip]));
  const getKey = (ref) => {
    const [bank, id] = ref.split('/');
    return sport === 'football'
      ? `football/body-${bank}/player/sequence_${id}`
      : `basketball/${bank}/player/${id}`;
  };
  const data = new Map();
  let activeFile;
  let bank;
  return (ref) => {
    const key = getKey(ref);
    if (data.has(key)) return data.get(key);
    const clip = byKey.get(key);
    assert(clip, 'Unknown player motion ' + key);
    if (clip.file !== activeFile) {
      activeFile = clip.file;
      bank = readGlb(new URL(clip.file, directory));
    }
    const animation = bank.doc.animations.find((item) => item.name === clip.clip);
    rig.reset();
    const sample = evaluator(rig, joints.points, joints.travel, tracksFor(bank, animation));
    const duration = clip.durationSeconds;
    const count = Math.max(1, Math.ceil(duration * 60));
    const frames = Array.from({ length: count + 1 }, (_, index) => {
      const time = (duration * index) / count;
      const pose = sample(time);
      const facing = heading(pose);
      const leftGrip = pose.leftBallGrip ?? pose.leftHand;
      const rightGrip = pose.rightBallGrip ?? pose.rightHand;
      const grip = center(leftGrip, rightGrip);
      return {
        ...pose,
        time,
        facing,
        leftGrip,
        rightGrip,
        grip,
        look: lookInHeadFrame
          .clone()
          .applyQuaternion(head.getWorldQuaternion(headRotation))
          .setY(0)
          .normalize(),
        ankleY: Math.min(pose.leftFoot.y, pose.rightFoot.y),
        hipHeight: pose.pelvis.y - Math.min(pose.leftFoot.y, pose.rightFoot.y),
        shoulderY: (pose.leftShoulder.y + pose.rightShoulder.y) / 2,
        gripForward: -relative(grip, pose.pelvis, facing ?? 0).z,
      };
    });
    const getFrame = (time) =>
      frames[
        Math.round((Math.min(Math.max(time, 0), duration) * count) / Math.max(duration, 0.000001))
      ];
    const result = { clip, frames, getFrame, ref };
    data.set(key, result);
    return result;
  };
}

function hipAndHands(frame, floor) {
  return {
    hipAboveAnklesM: round(frame.hipHeight),
    meanShoulderAboveHipsM: round(frame.shoulderY - frame.pelvis.y),
    leftKneeAboveAnklesM: round(frame.leftKnee.y - frame.ankleY),
    rightKneeAboveAnklesM: round(frame.rightKnee.y - frame.ankleY),
    lowestGripAboveAnkleFloorM: round(Math.min(frame.leftGrip.y, frame.rightGrip.y) - floor),
    highestGripAboveAnkleFloorM: round(Math.max(frame.leftGrip.y, frame.rightGrip.y) - floor),
    gripForwardM: round(frame.gripForward),
    handGapM: round(frame.leftGrip.distanceTo(frame.rightGrip)),
  };
}

const body = (pose, landmark) => relative(pose[landmark], pose.pelvis, pose.facing ?? 0);
const points = [
  'head',
  'leftElbow',
  'rightElbow',
  'leftHand',
  'rightHand',
  'leftKnee',
  'rightKnee',
  'leftFoot',
  'rightFoot',
];
function mismatch(first, second) {
  const squares = points.map((point) => body(first, point).distanceToSquared(body(second, point)));
  return {
    poseRmsM: round(Math.sqrt(squares.reduce((a, b) => a + b, 0) / squares.length)),
    maxLandmarkGapM: round(Math.sqrt(Math.max(...squares))),
    maxAnkleGapM: round(
      Math.max(
        ...['leftFoot', 'rightFoot'].map((point) =>
          body(first, point).distanceTo(body(second, point)),
        ),
      ),
    ),
  };
}

function measurePose(spec, takes) {
  const { name, hand, maximum, minimum, seconds } = spec.cue;
  const take = takes[0];
  const ankleFloor = Math.min(...take.frames.map((frame) => frame.ankleY));
  const value = (frame) => hipAndHands(frame, ankleFloor)[name];
  const legal = take.frames.filter(
    (frame) =>
      (minimum === undefined || value(frame) >= minimum) &&
      (maximum === undefined || value(frame) <= maximum),
  );
  assert(legal.length, 'No sampled pose in the specified ' + name + ' range');
  const frame = seconds === undefined ? legal[0] : take.getFrame(seconds);
  assert(legal.includes(frame), `No matching ${name} near ${seconds}s. Measured ${value(frame)}`);
  const index = take.frames.indexOf(frame);
  let first = index;
  let last = index;
  const passing = new Set(legal);
  while (first > 0 && passing.has(take.frames[first - 1])) first--;
  while (last < take.frames.length - 1 && passing.has(take.frames[last + 1])) last++;
  return {
    cueSeconds: round(frame.time),
    validCueWindowSeconds: [round(take.frames[first].time), round(take.frames[last].time)],
    cue: name,
    ...(hand ? { hand } : {}),
    measuredAtCue: hipAndHands(frame, ankleFloor),
    spec: {
      ...(minimum !== undefined ? { min: minimum } : {}),
      ...(maximum !== undefined ? { max: maximum } : {}),
    },
  };
}

function measureMotion(spec, [take]) {
  const { clip, frames, getFrame } = take;
  const [start, end] = spec.window ?? [0, clip.durationSeconds];
  assert(
    start >= 0 && end > start && end <= clip.durationSeconds + 0.0001,
    'Invalid motion window',
  );
  const first = getFrame(start);
  const last = getFrame(end);
  const range = frames.slice(frames.indexOf(first), frames.indexOf(last) + 1);
  const seconds = last.time - first.time;
  const entry = relative(last.pelvis, first.pelvis, first.facing ?? 0);
  const step = (a, b) => b - a;
  const travel = range
    .slice(1)
    .reduce(
      (sum, frame, index) => sum + horizontal(frame.pelvis.clone().sub(range[index].pelvis)),
      0,
    );
  const delta = range[0].pelvis.clone().multiplyScalar(0);
  const lowFootFloor = Math.min(...range.map((frame) => frame.ankleY));
  const stanceSpeeds = [];
  for (let i = 1; i < range.length; i++) {
    const prev = range[i - 1];
    const curr = range[i];
    const side = curr.leftFoot.y < curr.rightFoot.y ? 'leftFoot' : 'rightFoot';
    if (Math.max(curr[side].y, prev[side].y) > lowFootFloor + 0.045) continue;
    delta
      .copy(curr[side])
      .sub(prev[side])
      .multiplyScalar(1 / step(prev.time, curr.time))
      .setY(0);
    stanceSpeeds.push(relative(delta, curr.pelvis.clone().multiplyScalar(0), first.facing ?? 0).z);
  }
  stanceSpeeds.sort((a, b) => a - b);
  const endpoints = mismatch(first, last);
  if (spec.mode === 'cycle') {
    assert(
      endpoints.poseRmsM <= (spec.loopPoseToleranceM ?? 0.07) &&
        endpoints.maxAnkleGapM <= (spec.loopAnkleToleranceM ?? 0.095),
      'Loop pose or support changes too much at its seam ' + JSON.stringify(endpoints),
    );
    if (spec.travel === 'external')
      assert(stanceSpeeds.length >= 3, 'Too few support frames to estimate external travel');
  }
  const third = seconds / 3;
  const speed = (a, b) => horizontal(b.pelvis.clone().sub(a.pelvis)) / (b.time - a.time);
  const beginningMps = speed(first, getFrame(first.time + third));
  const endingMps = speed(getFrame(last.time - third), last);
  if (spec.mode === 'accelerate')
    assert(endingMps > beginningMps + 0.35, 'No measurable increase in root speed');
  if (spec.mode === 'brake')
    assert(beginningMps > endingMps + 0.35, 'No measurable decrease in root speed');
  if (spec.mode === 'backward')
    assert(
      entry.z > 0.18 && entry.z > Math.abs(entry.x) * 0.6,
      'Travel did not indicate a drop backward',
    );
  if (spec.mode === 'lateral')
    assert(
      Math.abs(entry.x) > Math.abs(entry.z) * 1.15 && Math.abs(entry.x) > 0.18,
      'Window did not travel laterally',
    );
  if (spec.minTurn !== undefined)
    assert(
      Math.abs(clip.measurements.heading.changeDegrees) >= spec.minTurn,
      'Too little recorded heading change',
    );
  return {
    windowSeconds: [round(first.time), round(last.time)],
    travel: spec.travel ?? 'clip',
    translationInEntryFrameM: vec(entry),
    pathM: round(travel),
    grossYawChangeDegrees: clip.measurements.heading.changeDegrees,
    openingMps: round(beginningMps),
    closingMps: round(endingMps),
    ...(spec.loopBlendSeconds ? { loopBlendSeconds: spec.loopBlendSeconds } : {}),
    ...(spec.travel === 'external' && stanceSpeeds.length
      ? {
          estimatedForwardGroundSpeedMps: round(stanceSpeeds[Math.floor(stanceSpeeds.length / 2)]),
          stanceVelocitySamples: stanceSpeeds.length,
          ...(spec.reviewedGroundSpeedMps !== undefined
            ? { reviewedGroundSpeedMps: spec.reviewedGroundSpeedMps }
            : {}),
        }
      : {}),
    endpointDifference: endpoints,
  };
}

function measureTransition(spec, [first, second]) {
  const exit = first.getFrame(spec.cut?.[0] ?? first.clip.durationSeconds);
  const entry = second.getFrame(spec.cut?.[1] ?? 0);
  const gap = mismatch(exit, entry);
  assert(
    gap.poseRmsM <= 0.085 && gap.maxAnkleGapM <= 0.15,
    'Join exceeds the body or ankle difference limit ' + JSON.stringify(gap),
  );
  const yaw = angle(exit) - angle(entry);
  return {
    exitSeconds: round(exit.time),
    entrySeconds: round(entry.time),
    incomingYawOffsetRadians: round(yaw),
    incomingRootOffsetM: vec(exit.pelvis.clone().sub(rotate(entry.pelvis, yaw))),
    ...gap,
  };
}

const gravity = 9.81;
const angle = (pose) => pose.facing ?? 0;
const rotate = (point, yaw) =>
  point
    .clone()
    .set(
      point.x * Math.cos(yaw) + point.z * Math.sin(yaw),
      point.y,
      point.z * Math.cos(yaw) - point.x * Math.sin(yaw),
    );
const axis = (pose, side, up, front) =>
  pose.pelvis
    .clone()
    .set(
      Math.cos(angle(pose)) * side - Math.sin(angle(pose)) * front,
      up,
      -Math.sin(angle(pose)) * side - Math.cos(angle(pose)) * front,
    );
const gripByHand = (pose, hand) =>
  hand === 'left' ? pose.leftGrip : hand === 'right' ? pose.rightGrip : pose.grip;
const at = ({ origin, velocity }, seconds) =>
  origin
    .clone()
    .addScaledVector(velocity, seconds)
    .setY(origin.y + velocity.y * seconds - (gravity * seconds * seconds) / 2);

function flight(origin, destination, seconds) {
  const velocity = destination
    .clone()
    .sub(origin)
    .multiplyScalar(1 / seconds);
  velocity.y += (gravity * seconds) / 2;
  return { origin, velocity };
}

function bodyClearance(pose, ball) {
  const chest = center(pose.leftShoulder, pose.rightShoulder);
  return Math.min(chest.distanceTo(ball), pose.pelvis.distanceTo(ball), pose.head.distanceTo(ball));
}

function measureDelivery(spec, [take]) {
  const { band, hand, distance, seconds, targetY, minTravel = 0.12 } = spec;
  const frames = take.frames;
  const window = spec.window ?? [0.07, take.clip.durationSeconds];
  const options = frames
    .flatMap((pose) => {
      if (pose.time < window[0] || pose.time > window[1]) return [];
      const handAt = gripByHand(pose, hand);
      const previous = take.getFrame(pose.time - 0.075);
      const motion = handAt.clone().sub(gripByHand(previous, hand));
      const forward = -relative(handAt, pose.pelvis, angle(pose)).z;
      const rise = handAt.y - pose.shoulderY;
      if (
        rise < band[0] ||
        rise > band[1] ||
        forward < (spec.minimumForward ?? 0.15) ||
        motion.length() < minTravel
      )
        return [];
      if (
        spec.minimumLateral !== undefined &&
        Math.abs(relative(handAt, pose.pelvis, angle(pose)).x) < spec.minimumLateral
      )
        return [];
      if (hand === 'both' && pose.leftGrip.distanceTo(pose.rightGrip) > 0.52) return [];
      if (spec.maximumAnkleY !== undefined && pose.ankleY > spec.maximumAnkleY) return [];
      if (spec.minimumAnkleY !== undefined && pose.ankleY < spec.minimumAnkleY) return [];
      const aim = spec.rim
        ? axis(pose, spec.rimSide ?? 0, 0, 1).normalize()
        : motion.clone().setY(0).normalize();
      if (aim.lengthSq() < 0.9 || aim.dot(axis(pose, 0, 0, 1)) < 0.15) return [];
      const headOffsetDegrees =
        (Math.acos(Math.max(-1, Math.min(1, aim.dot(pose.look)))) * 180) / Math.PI;
      if (spec.minLookAway !== undefined && headOffsetDegrees < spec.minLookAway) return [];
      const destination = handAt
        .clone()
        .addScaledVector(aim, distance)
        .setY(targetY ?? handAt.y);
      const path = flight(handAt, destination, seconds);
      if (spec.rim && path.velocity.y >= gravity * seconds) return [];
      const clearance = Math.min(
        ...[0.05, 0.085, 0.12].map((dt) =>
          bodyClearance(take.getFrame(pose.time + dt), at(path, dt)),
        ),
      );
      if (clearance < 0.25) return [];
      return [
        {
          pose,
          handAt,
          motion,
          path,
          destination,
          clearance,
          headOffsetDegrees,
          score: forward + motion.length() * 0.6 + clearance * 0.25,
        },
      ];
    })
    .sort((first, second) => second.score - first.score);
  assert(options.length, 'No release cue cleared the specified grip, direction and flight checks');
  const { pose, motion, path, destination, clearance, headOffsetDegrees } = options[0];
  return {
    hand,
    releaseSeconds: round(pose.time),
    approachGripFrameDeltaM: vec(motion),
    launchM: vec(path.origin),
    launchVelocityMps: vec(path.velocity),
    destinationM: vec(destination),
    flightSeconds: seconds,
    peakBallCenterY: round(at(path, Math.max(0, Math.min(seconds, path.velocity.y / gravity))).y),
    departureBodyLandmarkClearanceM: round(clearance),
    lowerAnkleYAtReleaseM: round(pose.ankleY),
    ...(spec.minLookAway !== undefined
      ? { headAwayFromPassDegrees: round(headOffsetDegrees) }
      : {}),
    ...(spec.rim ? { rimEntryDownwardMps: round(gravity * seconds - path.velocity.y) } : {}),
  };
}

function measureReceive(spec, [take]) {
  const { band, hand, lane = 'front' } = spec;
  const floor = Math.min(...take.frames.map((pose) => pose.ankleY));
  const options = take.frames
    .flatMap((pose) => {
      if (pose.time < 0.06 || pose.time + 0.06 > take.clip.durationSeconds) return [];
      const catchAt = gripByHand(pose, hand);
      const rise = catchAt.y - pose.pelvis.y;
      const forward = -relative(catchAt, pose.pelvis, angle(pose)).z;
      const gap = pose.leftGrip.distanceTo(pose.rightGrip);
      if (
        rise < band[0] ||
        rise > band[1] ||
        (hand === 'both' && gap > 0.46) ||
        (hand !== 'both' && gap < 0.28)
      )
        return [];
      if (lane === 'front' && forward < 0.23) return [];
      if (lane === 'rear' && forward > 0.22) return [];
      if (spec.minimumLift !== undefined && pose.ankleY < floor + spec.minimumLift) return [];
      const next = gripByHand(take.getFrame(pose.time + 0.07), hand);
      const maxNextGripTravelM = catchAt.distanceTo(next);
      if (maxNextGripTravelM > 0.53) return [];
      const entry = lane === 'front' ? axis(pose, 0.2, 0.18, 1) : axis(pose, 0.6, 0.8, -1);
      const seconds = 0.18;
      const path = flight(catchAt.clone().addScaledVector(entry, 2.8), catchAt, seconds);
      const clearance = Math.min(
        ...[0.08, 0.11, 0.14, 0.16].map((dt) =>
          bodyClearance(take.getFrame(pose.time + dt - seconds), at(path, dt)),
        ),
      );
      if (clearance < 0.29) return [];
      return [
        {
          pose,
          gap,
          clearance,
          catchAt,
          maxNextGripTravelM,
          path,
          seconds,
          score: clearance - 0.25 * gap - 0.4 * maxNextGripTravelM,
        },
      ];
    })
    .sort((first, second) => second.score - first.score);
  assert(
    options.length,
    'No reachable grip window passed the incoming lane, height and body-clearance checks',
  );
  const { pose, gap, clearance, catchAt, maxNextGripTravelM, path, seconds } = options[0];
  return {
    hand,
    lane,
    catchSeconds: round(pose.time),
    catchM: vec(catchAt),
    catchHeightAboveHipsM: round(catchAt.y - pose.pelvis.y),
    handGapM: round(gap),
    lowerAnkleClearanceM: round(pose.ankleY - floor),
    approachStartM: vec(path.origin),
    approachVelocityMps: vec(path.velocity),
    approachSeconds: seconds,
    approachBodyLandmarkClearanceM: round(clearance),
    gripTravelNext70MsM: round(maxNextGripTravelM),
  };
}

function measureSnapAt(spec, snapper, receiver, depth, catchClock) {
  const initial = snapper.frames[0];
  const release = snapper.getFrame(spec.release);
  const catchPose = receiver.getFrame(catchClock);
  const backward = axis(initial, 0, 0, -1);
  const yaw = angle(initial) - angle(catchPose);
  const offset = initial.pelvis
    .clone()
    .addScaledVector(backward, depth)
    .sub(rotate(catchPose.pelvis, yaw));
  offset.y = initial.ankleY - catchPose.ankleY;
  const target = rotate(catchPose.grip, yaw).add(offset);
  const path = flight(release.rightGrip, target, spec.seconds);
  if (
    path.velocity.dot(backward) <= 0.05 ||
    catchPose.leftGrip.distanceTo(catchPose.rightGrip) > 0.42
  )
    return null;
  const samples = Array.from({ length: 11 }, (_, i) => {
    const t = (spec.seconds * i) / 10;
    const pose = snapper.getFrame(release.time + t);
    const ball = at(path, t);
    return {
      t,
      kneeClearance: Math.min(ball.distanceTo(pose.leftKnee), ball.distanceTo(pose.rightKnee)),
      hipClearance: ball.distanceTo(pose.pelvis),
    };
  });
  const kneeClearance = Math.min(...samples.map((x) => x.kneeClearance));
  const hipClearance = Math.min(...samples.map((x) => x.hipClearance));
  if (kneeClearance <= 0.1 || hipClearance <= 0.18) return null;
  return {
    releaseSeconds: round(release.time),
    receiveSeconds: round(catchPose.time),
    receiverYawRadians: round(yaw),
    receiverRootOffsetM: vec(offset),
    launchM: vec(path.origin),
    launchVelocityMps: vec(path.velocity),
    receiveM: vec(target),
    flightSeconds: spec.seconds,
    depthM: depth,
    kneeClearanceM: round(kneeClearance),
    hipClearanceM: round(hipClearance),
  };
}

function measureSnap(spec, [snapper, receiver]) {
  const samples = (spec.depths ?? [spec.depth])
    .flatMap((depth) =>
      (spec.catchTimes ?? [spec.catch])
        .map((time) => measureSnapAt(spec, snapper, receiver, depth, time))
        .filter(Boolean),
    )
    .sort(
      (a, b) =>
        Math.min(b.kneeClearanceM, b.hipClearanceM) - Math.min(a.kneeClearanceM, a.hipClearanceM),
    );
  assert(samples.length, 'The first choice for the snap crosses a knee or hip landmark');
  return samples[0];
}

function measureHuddle(spec, [take]) {
  const pose = take.getFrame(0.25);
  const bodyWidth = pose.leftShoulder.distanceTo(pose.rightShoulder) + 0.12;
  const placements = Array.from({ length: spec.actors }, (_, i) => {
    const theta = (i / spec.actors) * Math.PI * 2;
    return {
      relativePositionM: [
        round(spec.radius * Math.sin(theta)),
        0,
        round(spec.radius * Math.cos(theta)),
      ],
      facingYawRadians: round(theta),
    };
  });
  const gap = 2 * spec.radius * Math.sin(Math.PI / spec.actors);
  assert(gap > bodyWidth + 0.08, 'Standing players overlap at huddle spacing');
  return {
    stanceSampleSeconds: round(pose.time),
    whileHoldingWindowSeconds: [0, take.clip.durationSeconds],
    minSpacingM: round(gap),
    shoulderWidthWithAllowanceM: round(bodyWidth),
    placements,
  };
}

function measureSequence(spec, takes) {
  return {
    phases: takes.map((take, index) => ({
      role: spec.phases[index],
      seconds: take.clip.durationSeconds,
    })),
    joins: takes.slice(1).map((take, index) => measureTransition(spec, [takes[index], take])),
  };
}

function measureRoute(spec, takes) {
  assert(
    spec.phases.length === takes.length && spec.headings.length === takes.length,
    'Path headings and labels must match its phases',
  );
  const joins = takes.slice(1).map((incoming, index) => {
    const outgoing = takes[index];
    const exitFrames = outgoing.frames.filter(
      (p) => p.time >= (spec.minimumExitTime ?? outgoing.clip.durationSeconds * 0.55),
    );
    const entryFrames = incoming.frames.filter(
      (p) => p.time <= (spec.maximumEntryTime ?? incoming.clip.durationSeconds * 0.42),
    );
    let best;
    for (const exit of exitFrames)
      for (const entry of entryFrames) {
        const pose = mismatch(exit, entry);
        const score = pose.poseRmsM + pose.maxAnkleGapM * 0.29;
        if (!best || score < best.score) best = { pose, score, exit, entry };
      }
    assert(best, 'No join window between the specified cues');
    const { pose, exit, entry } = best;
    assert(
      pose.poseRmsM <= (spec.maxPoseGap ?? 0.15) && pose.maxAnkleGapM <= (spec.maxAnkleGap ?? 0.24),
      'No blend window with nearby foot and body poses: ' + JSON.stringify(pose),
    );
    const yaw = angle(exit) - angle(entry);
    return {
      exitSeconds: round(exit.time),
      entrySeconds: round(entry.time),
      suggestedBlendSeconds: pose.poseRmsM < 0.075 ? 0.1 : (spec.blendSeconds ?? 0.17),
      yawOffsetRadians: round(yaw),
      rootOffsetM: vec(exit.pelvis.clone().sub(rotate(entry.pelvis, yaw))),
      ...pose,
    };
  });
  const phases = takes.map((take, index) => {
    const role = spec.phases[index];
    const first = take.getFrame(joins[index - 1]?.entrySeconds ?? 0);
    const last = take.getFrame(joins[index]?.exitSeconds ?? take.clip.durationSeconds);
    const move = last.pelvis.clone().sub(first.pelvis);
    assert(
      spec.stationary || role === 'stride' || horizontal(move) > 0.14,
      'Phase does not cover usable ground: ' + role,
    );
    return {
      role,
      trackTravelInBodyFrameM: vec(relative(last.pelvis, first.pelvis, angle(first))),
      trackYawDegrees: round(
        (Math.atan2(Math.sin(angle(last) - angle(first)), Math.cos(angle(last) - angle(first))) *
          180) /
          Math.PI,
      ),
      windowSeconds: [round(first.time), round(last.time)],
    };
  });
  return { phases, joins, headingsRelativeToStartDegrees: spec.headings };
}

function measureReceiveAndDeliver(spec, [first, second]) {
  const gather =
    spec.gather === 'receive'
      ? measureReceive(spec.before, [first])
      : measureHold(spec.before, [first]);
  const delivery = measureDelivery(spec.after, [second]);
  const trim = measureRoute(
    {
      ...spec,
      phases: [spec.gather, 'release'],
      headings: [0, spec.heading ?? 0],
      stationary: true,
      minimumExitTime: gather.catchSeconds ?? gather.holdWindowSeconds[0],
      maximumEntryTime: Math.max(0, delivery.releaseSeconds - 0.065),
    },
    [first, second],
  );
  const join = trim.joins[0];
  const exit = first.getFrame(join.exitSeconds);
  const entry = second.getFrame(join.entrySeconds);
  const incomingGrip = rotate(gripByHand(entry, delivery.hand), join.yawOffsetRadians).add(
    exit.pelvis.clone().fromArray(join.rootOffsetM),
  );
  const outgoingGrip = gripByHand(exit, spec.before.hand);
  const gripGap = incomingGrip.distanceTo(outgoingGrip);
  assert(
    gripGap < 0.24 || (spec.adaptBallBlend && gripGap < 0.31),
    'The ball anchors are too far apart at the visual handoff between clips',
  );
  return { gather, delivery, ...trim, gripGapAtJoinM: round(gripGap) };
}

function measureInterruptedContact(spec, [windup, defender, reaction]) {
  const delivery = measureDelivery(spec.release, [windup]);
  const contacts = spec.pretested
    ? read('docs/gameplay-motion-library/football-contact-placements.json')
        .placements.filter(
          (pair) =>
            pair.action === spec.pretested &&
            pair.clips[0] === defender.clip.key &&
            pair.clips[1] === reaction.clip.key,
        )
        .map((pair) => ({
          contactSeconds: pair.contactSeconds,
          secondActorRootOffsetM: pair.secondActorOffsetM,
          secondActorYawRadians: pair.secondActorYawRadians,
          samples: {
            gripHeightErrorM: pair.gripHeightErrorM,
            pelvisGapAtContactM: pair.pelvisGapAtContactM,
            handToTargetNextSampleM: pair.handToTargetNextSampleM,
          },
        }))
    : contactChoices(spec, [defender, reaction]);
  const windupFrames = windup.frames.filter(
    (p) => p.time >= spec.interruptAfter && p.time < delivery.releaseSeconds - 0.041,
  );
  const options = contacts
    .flatMap((contact) => {
      const after = reaction.getFrame(contact.contactSeconds[1]);
      return windupFrames.map((before) => ({
        before,
        after,
        contact,
        gap: mismatch(before, after),
      }));
    })
    .sort((a, b) => a.gap.poseRmsM - b.gap.poseRmsM);
  const best = options.find(({ gap }) => gap.poseRmsM < 0.29 && gap.maxAnkleGapM < 0.34);
  assert(
    best,
    'No quarterback windup can meet the paired sack before release within the bridge limits: ' +
      JSON.stringify(
        options[0]?.gap ?? { contacts: contacts.length, windupFrames: windupFrames.length },
      ),
  );
  const { before, after, contact, gap } = best;
  const rotation = contact.secondActorYawRadians + angle(after) - angle(before);
  const targetOffset = before.pelvis.clone().fromArray(contact.secondActorRootOffsetM);
  const interruptedRootOffset = rotate(after.pelvis, contact.secondActorYawRadians)
    .add(targetOffset)
    .sub(rotate(before.pelvis, rotation));
  return {
    interruptWindupAtSeconds: round(before.time),
    uninterruptedReleaseSeconds: delivery.releaseSeconds,
    quarterbackWindupYawRadians: round(rotation),
    quarterbackWindupRootOffsetM: vec(interruptedRootOffset),
    reactionEntrySeconds: round(after.time),
    defenderContactSeconds: contact.contactSeconds[0],
    reactionYawRadians: contact.secondActorYawRadians,
    reactionRootOffsetM: contact.secondActorRootOffsetM,
    suggestedBlendSeconds: 0.15,
    ...gap,
    contactWindow: contact.samples,
  };
}

function measureGroundBall(spec, [take]) {
  const floor = Math.min(...take.frames.map((frame) => frame.ankleY)) - spec.ankleAboveFloorM;
  const reachable = take.frames.filter((pose) => {
    const grip = gripByHand(pose, spec.hand);
    return (
      grip.y >= floor + spec.radius * 0.85 &&
      grip.y <= floor + spec.radius + 0.12 &&
      -relative(grip, pose.pelvis, angle(pose)).z > 0.18 &&
      pose.time < take.clip.durationSeconds - 0.035
    );
  });
  assert(reachable.length, 'The selected hand cannot reach the loose ball above the floor');
  const pose = reachable.reduce((best, p) =>
    gripByHand(p, spec.hand).y < gripByHand(best, spec.hand).y ? p : best,
  );
  const grip = gripByHand(pose, spec.hand);
  const ball = grip.clone().setY(floor + spec.radius);
  const continuation = take.getFrame(pose.time + 0.045);
  return {
    takeSeconds: round(pose.time),
    grip: spec.hand,
    floorY: round(floor),
    ballBeforePickupM: vec(ball),
    contactGripM: vec(grip),
    gripGapAtPickupM: round(grip.distanceTo(ball)),
    grip45msLaterM: vec(gripByHand(continuation, spec.hand)),
  };
}

function measureRedirect(spec, [take]) {
  const hand = spec.hand;
  const [minimum, maximum] = spec.height;
  const floor = spec.floorY ?? Math.min(...take.frames.map((p) => p.ankleY));
  const plausible = take.frames.filter((p) => {
    const grip = gripByHand(p, hand);
    return (
      grip.y - floor >= minimum &&
      grip.y - floor <= maximum &&
      grip.distanceTo(spot(p, 'chest')) >= spec.minReach &&
      p.time >= 0.04
    );
  });
  assert(plausible.length, 'The chosen hand does not reach the target height band');
  const pose = plausible.reduce((best, p) =>
    gripByHand(p, hand).y > gripByHand(best, hand).y ? p : best,
  );
  const grip = gripByHand(pose, hand);
  const lift = spec.rim ? Math.max(0, 3.071 - grip.y - (spec.dunk ? -0.12 : 0.39)) : 0;
  assert(
    lift <= (spec.maxLift ?? 0),
    'The contact would require more vertical alignment than the adaptation allows',
  );
  const start = grip.clone().add(axis(pose, 0, lift, 0));
  const incoming = flight(start.clone().add(axis(pose, -0.39, 0.64, 0.59)), start, 0.21);
  const destination = start
    .clone()
    .add(axis(pose, spec.side ?? 0.08, spec.up ?? 0.35, spec.distance ?? 0.56));
  if (spec.rim) destination.y = 3.071;
  const outgoing = flight(start, destination, spec.flightSeconds ?? 0.39);
  if (spec.dunk) assert(outgoing.velocity.y < 0, 'The dunk needs a downward ball exit');
  return {
    hand,
    redirectSeconds: round(pose.time),
    contactM: vec(start),
    rootLiftAtContactM: round(lift),
    incomingStartM: vec(incoming.origin),
    incomingVelocityMps: vec(incoming.velocity),
    incomingSeconds: 0.21,
    outgoingVelocityMps: vec(outgoing.velocity),
    destinationM: vec(destination),
    outgoingSeconds: spec.flightSeconds ?? 0.39,
  };
}

function measureHold(spec, [take]) {
  const {
    hand,
    maxGap = 0.45,
    maxElbowExtension = 0.47,
    lowerGripM = -0.08,
    upperGripM = 0.71,
    reachM = 0.63,
    frontLimit = -0.07,
    seconds = 0.16,
  } = spec;
  const frames = take.frames;
  const isHeld = (pose) => {
    const grip = gripByHand(pose, hand);
    const relativeGrip = relative(grip, pose.pelvis, angle(pose));
    const elbow = hand === 'left' ? pose.leftElbow : pose.rightElbow;
    return (
      relativeGrip.y > lowerGripM &&
      relativeGrip.y < upperGripM &&
      relativeGrip.z > -reachM &&
      relativeGrip.z < frontLimit &&
      (hand === 'both'
        ? pose.leftGrip.distanceTo(pose.rightGrip) <= maxGap
        : grip.distanceTo(elbow) <= maxElbowExtension)
    );
  };
  let best = [frames[0], frames[0]];
  let start = null;
  for (const pose of frames) {
    if (!isHeld(pose)) {
      start = null;
      continue;
    }
    start ??= pose;
    if (pose.time - start.time > best[1].time - best[0].time) best = [start, pose];
  }
  assert(
    best[1].time - best[0].time >= seconds,
    'No continuous grip near torso within the requested time',
  );
  return {
    hand,
    holdWindowSeconds: best.map((p) => round(p.time)),
    startBallCenterM: vec(gripByHand(best[0], hand)),
    endBallCenterM: vec(gripByHand(best[1], hand)),
    displacementWhileHeldM: round(horizontal(best[1].pelvis.clone().sub(best[0].pelvis))),
  };
}

function measureLanding(spec, [take]) {
  const floor = spec.ankleFloor ?? Math.min(...take.frames.map((p) => p.ankleY));
  const frames = take.frames;
  const peak = frames.reduce((best, p) => (p.ankleY > best.ankleY ? p : best));
  assert(
    peak.ankleY - floor >= 0.075,
    'Both feet stay too near the floor for the required landing',
  );
  const touch = frames.find((p) => p.time > peak.time && p.ankleY <= floor + 0.06);
  assert(touch, 'No foot support returned after the airborne window');
  const settle = frames.find(
    (p) => p.time >= touch.time && Math.max(p.leftFoot.y, p.rightFoot.y) <= floor + 0.12,
  );
  assert(settle, 'The second foot does not reach the support window');
  const from = take.getFrame(touch.time - 0.12);
  const to = take.getFrame(settle.time + 0.12);
  const entrySpeed =
    horizontal(touch.pelvis.clone().sub(from.pelvis)) / Math.max(0.01, touch.time - from.time);
  const exitSpeed =
    horizontal(to.pelvis.clone().sub(settle.pelvis)) / Math.max(0.01, to.time - settle.time);
  if (spec.stop)
    assert(
      exitSpeed < Math.max(0.5, entrySpeed * 0.72),
      'The landing continues into a running stride',
    );
  return {
    peakSeconds: round(peak.time),
    firstTouchSeconds: round(touch.time),
    twoFootSupportSeconds: round(settle.time),
    lowestAnkleClearanceAtPeakM: round(peak.ankleY - floor),
    entrySpeedMps: round(entrySpeed),
    exitSpeedMps: round(exitSpeed),
    twoFootSupportRelativeM: vec(relative(settle.rightFoot, settle.leftFoot, angle(settle))),
  };
}

function measureSlide(spec, [take]) {
  const p = take.getFrame(spec.cue);
  const from = take.getFrame(p.time - 0.105);
  const foot = ['leftFoot', 'rightFoot'].map((side) => body(p, side));
  const floor = Math.min(...take.frames.map((f) => f.ankleY));
  const hip = p.pelvis.y - floor;
  const travel = relative(p.pelvis, from.pelvis, angle(p));
  assert(
    foot.every((v) => v.z < -0.31) && hip < 0.5 && p.head.y - p.pelvis.y > 0.37,
    'No upright feet-first grounded slide posture',
  );
  assert(horizontal(travel) > 0.14, 'No measurable slide translation');
  return {
    feetFirstPoseSeconds: round(p.time),
    sequenceWindowSeconds: [round(Math.max(0, p.time - 0.34)), take.clip.durationSeconds],
    feetForwardM: foot.map((v) => round(-v.z)),
    pelvisHeightAboveAnkleFloorM: round(hip),
    nearbyRootTravelM: vec(travel),
  };
}

function measureFootPivot(spec, [take]) {
  const hold = measureHold(spec, [take]);
  const [from, to] = hold.holdWindowSeconds;
  const rotateDegrees = spec.rotateDegrees;
  const sample = take.frames.filter((f) => f.time >= from && f.time <= to);
  const floor = Math.min(...sample.map((f) => f.ankleY));
  const support = [
    ...sample.flatMap((pose) => ['leftFoot', 'rightFoot'].map((name) => ({ pose, name }))),
  ]
    .filter(({ pose, name }) => pose[name].y <= floor + 0.05)
    .sort((a, b) => a.pose[a.name].y - b.pose[b.name].y)[0];
  assert(
    support && to - from > 0.25,
    'Missing a low support foot and a continuous grip for the turn',
  );
  const stationary = support.pose[support.name];
  const sweeps = sample.map((pose) => {
    const opposite = pose[support.name === 'leftFoot' ? 'rightFoot' : 'leftFoot'];
    const fraction = (pose.time - from) / (to - from);
    const yaw = (rotateDegrees * fraction * Math.PI) / 180;
    const translation = stationary.clone().sub(rotate(pose[support.name], yaw));
    const hip = rotate(pose.pelvis, yaw).add(translation);
    return {
      seconds: round(pose.time),
      yawRadians: round(yaw),
      rootOffsetM: vec(translation),
      hip,
      spacing: horizontal(opposite.clone().sub(pose[support.name])),
    };
  });
  assert(
    Math.min(...sweeps.map((item) => item.spacing)) > 0.07,
    'The stepping foot crosses the support ankle',
  );
  return {
    ...hold,
    rotateDegrees,
    supportFoot: support.name,
    supportAnklePositionM: vec(stationary),
    rootSamples: sweeps
      .filter((_, i) => i % 5 === 0 || i === sweeps.length - 1)
      .map(({ hip: _hip, spacing: _spacing, ...item }) => item),
  };
}

function toSegment(point, first, last) {
  const delta = last.clone().sub(first);
  const projection = point.clone().sub(first).dot(delta) / Math.max(delta.lengthSq(), 0.00001);
  return point.distanceTo(
    first.clone().addScaledVector(delta, Math.min(1, Math.max(0, projection))),
  );
}

function measureBounce(spec, [take]) {
  const options = [];
  const hand = spec.hand;
  const frames = take.frames;
  for (const start of frames.filter((_, i) => i % 2 === 0)) {
    const origin = gripByHand(start, hand);
    const startLoc = relative(origin, start.pelvis, angle(start));
    const previous = gripByHand(take.getFrame(start.time - 0.045), hand);
    if (start.time < 0.035 || origin.y < 0.49 || origin.y > 1.24 || previous.y < origin.y - 0.025)
      continue;
    if (spec.protect && Math.abs(startLoc.x) < 0.26) continue;
    for (const end of frames.filter(
      (p, i) => i % 2 === 0 && p.time >= start.time + 0.3 && p.time <= start.time + 0.59,
    )) {
      const destination = gripByHand(end, hand);
      if (
        destination.y < 0.42 ||
        destination.y > 1.23 ||
        gripByHand(take.getFrame(end.time + 0.045), hand).y < destination.y - 0.04
      )
        continue;
      const dt = end.time - start.time;
      for (const fraction of [0.41, 0.46, 0.51, 0.56, 0.61]) {
        const downSeconds = dt * fraction;
        const upSeconds = dt - downSeconds;
        const bounce = origin.clone().lerp(destination, fraction).setY(0.141);
        const down = flight(origin, bounce, downSeconds);
        const up = flight(bounce, destination, upSeconds);
        const bounceRatio = up.velocity.y / (gravity * downSeconds - down.velocity.y);
        if (bounceRatio < 0.48 || bounceRatio > 0.91 || down.velocity.y > -0.24) continue;
        let clearance = Infinity;
        for (let i = 0; i <= 10; i++) {
          const t = (dt * i) / 10;
          const pose = take.getFrame(start.time + t);
          const ball = t <= downSeconds ? at(down, t) : at(up, t - downSeconds);
          for (const side of ['left', 'right']) {
            clearance = Math.min(
              clearance,
              toSegment(ball, pose[side + 'Knee'], pose[side + 'Foot']),
            );
          }
        }
        if (clearance < 0.18) continue;
        options.push({
          start,
          end,
          down,
          up,
          bounce,
          dt,
          downSeconds,
          bounceRatio,
          clearance,
          score: Math.abs(bounceRatio - 0.73) - 0.2 * Math.min(clearance, 0.5),
        });
      }
    }
  }
  options.sort((a, b) => a.score - b.score);
  assert(
    options.length,
    'No bounce return reached the same hand with leg clearance and usable restitution',
  );
  const { start, end, down, up, bounce, downSeconds, bounceRatio, clearance } = options[0];
  return {
    hand,
    releaseSeconds: round(start.time),
    floorTouchSeconds: round(start.time + downSeconds),
    returnToHandSeconds: round(end.time),
    launchM: vec(down.origin),
    launchVelocityMps: vec(down.velocity),
    bouncePointM: vec(bounce),
    reboundVelocityMps: vec(up.velocity),
    restitution: round(bounceRatio),
    minimumShinDistanceM: round(clearance),
  };
}

const spot = (p, name) => (name === 'chest' ? center(p.leftShoulder, p.rightShoulder) : p[name]);

function contactChoices(spec, [first, second]) {
  const actorFloor = (take) => Math.min(...take.frames.map(({ ankleY }) => ankleY));
  const floorDelta = actorFloor(first) - actorFloor(second);
  const options = [];
  const minGap = spec.minGap ?? 0.49;
  const sustain = spec.sustain ?? 0.07;
  const startSecond = spec.secondWindow ?? [0, second.clip.durationSeconds];
  for (const contact1 of first.frames) {
    if (contact1.time < 0.05 || contact1.time + sustain > first.clip.durationSeconds) continue;
    const hand = spot(contact1, spec.reach);
    if (hand.distanceTo(spot(contact1, 'chest')) < (spec.minReach ?? 0.35)) continue;
    for (const contact2 of second.frames) {
      if (contact2.time < startSecond[0] || contact2.time > startSecond[1]) continue;
      const yaw = angle(contact1) - angle(contact2) + (spec.relativeYaw ?? Math.PI);
      const baseTarget = rotate(spot(contact2, spec.target), yaw);
      const offset = hand.clone().sub(baseTarget);
      if (spec.contactPadding) offset.add(axis(contact1, 0, 0, spec.contactPadding));
      offset.y = floorDelta;
      const placement = (point) => rotate(point, yaw).add(offset);
      const handGap = hand.distanceTo(placement(spot(contact2, spec.target)));
      if (handGap > (spec.maxContactGap ?? 0.14)) continue;
      const relativePelvis = relative(placement(contact2.pelvis), contact1.pelvis, angle(contact1));
      if (spec.lane === 'front' && relativePelvis.z > -0.2) continue;
      if (spec.lane === 'rear' && relativePelvis.z < 0.2) continue;
      if (spec.lane === 'side' && Math.abs(relativePelvis.x) < Math.abs(relativePelvis.z) * 1.2)
        continue;
      const samples = [-0.05, 0, sustain * 0.5, sustain].map((delta) => {
        const p1 = first.getFrame(contact1.time + delta);
        const p2 = second.getFrame(contact2.time + delta);
        return {
          delta,
          gripGap: spot(p1, spec.reach).distanceTo(placement(spot(p2, spec.target))),
          hipGap: horizontal(p1.pelvis.clone().sub(placement(p2.pelvis))),
          headGap: p1.head.distanceTo(placement(p2.head)),
        };
      });
      if (samples.some((p) => p.hipGap < minGap || p.headGap < 0.26)) continue;
      const worstGripGap = Math.max(...samples.slice(1).map((p) => p.gripGap));
      if (worstGripGap > (spec.maxGripGap ?? 0.29)) continue;
      options.push({
        contact1,
        contact2,
        yaw,
        offset,
        handGap,
        samples,
        score: worstGripGap + handGap,
      });
    }
  }
  options.sort((a, b) => a.score - b.score);
  return options.map(({ contact1, contact2, offset, yaw, samples }) => ({
    reach: spec.reach,
    target: spec.target,
    contactSeconds: [round(contact1.time), round(contact2.time)],
    secondActorYawRadians: round(yaw),
    secondActorRootOffsetM: vec(offset),
    samples: samples.map(({ delta, gripGap, hipGap, headGap }) => ({
      timeFromContactSeconds: round(delta),
      handToTargetM: round(gripGap),
      pelvisGapM: round(hipGap),
      headGapM: round(headGap),
    })),
  }));
}

function measureContact(spec, takes) {
  const best = contactChoices(spec, takes)[0];
  assert(best, 'No hand contact with both actors clear at the requested facing and duration');
  return best;
}

function measureDoubleContact(spec, [first, second, target]) {
  const point = (take, t) => take.getFrame(t).pelvis;
  const firstContacts = contactChoices(spec, [first, target]);
  const secondContacts = Map.groupBy(
    contactChoices({ ...spec, ...spec.second }, [second, target]),
    (contact) => contact.contactSeconds[1],
  );
  assert(
    firstContacts.length && secondContacts.size,
    'One of the attackers could not reach the target with sufficient clearance',
  );
  for (const primary of firstContacts) {
    const [time, targetTime] = primary.contactSeconds;
    const firstAnchor = point(first, time).clone().fromArray(primary.secondActorRootOffsetM);
    const all = secondContacts.get(targetTime) ?? [];
    for (const other of all) {
      const otherTime = other.contactSeconds[0];
      const yaw = primary.secondActorYawRadians - other.secondActorYawRadians;
      const secondAnchor = point(second, otherTime).clone().fromArray(other.secondActorRootOffsetM);
      const offset = firstAnchor.clone().sub(rotate(secondAnchor, yaw));
      const spacing = [0, 0.03, 0.06].map((dt) => {
        const otherHip = rotate(point(second, otherTime + dt), yaw).add(offset);
        return round(horizontal(otherHip.sub(point(first, time + dt))));
      });
      if (Math.min(...spacing) <= spec.minTeamSpacing) continue;
      return {
        contactSeconds: [time, otherTime, targetTime],
        secondActor: { yawRadians: round(yaw), rootOffsetM: vec(offset) },
        targetActor: {
          yawRadians: primary.secondActorYawRadians,
          rootOffsetM: primary.secondActorRootOffsetM,
        },
        hipSpacingBetweenAttackersM: spacing,
        primaryContact: primary.samples,
        secondContact: other.samples,
      };
    }
  }
  assert.fail('The two attacks have no shared target frame with sufficient spacing');
}

function measureOverReach(spec, [rusher, blocker]) {
  const slot = blocker.frames[0];
  const rusherFloor = Math.min(...rusher.frames.map((pose) => pose.ankleY));
  const blockerFloor = Math.min(...blocker.frames.map((pose) => pose.ankleY));
  const yOffset = rusherFloor - blockerFloor;
  const adjustedShoulderHeight = slot[spec.target].y + yOffset;
  const poses = rusher.frames.filter(
    (p) => p.time >= 0.08 && p.time <= rusher.clip.durationSeconds - 0.08,
  );
  const options = poses
    .flatMap((pose) => {
      const hand = gripByHand(pose, spec.hand);
      const earlier = gripByHand(rusher.getFrame(pose.time - 0.07), spec.hand);
      const height = hand.y - adjustedShoulderHeight;
      if (height < 0.15 || earlier.y >= hand.y - 0.04) return [];
      const yaw = angle(pose) - angle(slot) + 2.6;
      const offset = hand.clone().sub(rotate(slot[spec.target], yaw)).setY(yOffset);
      const blockerHip = rotate(slot.pelvis, yaw).add(offset);
      const clearance = horizontal(blockerHip.clone().sub(pose.pelvis));
      if (clearance < 0.6 || clearance > 1.15) return [];
      return [{ pose, yaw, offset, clearance, height }];
    })
    .sort((a, b) => b.height - a.height);
  assert(
    options.length,
    'The upward reach cannot clear the opponent’s shoulder with both actors in place',
  );
  const { pose, yaw, offset, clearance, height } = options[0];
  return {
    armClearanceSeconds: round(pose.time),
    blockerSampleSeconds: 0,
    blockerYawRadians: round(yaw),
    blockerRootOffsetM: vec(offset),
    gripClearanceAboveShoulderM: round(height),
    pelvisClearanceM: round(clearance),
  };
}

const solvers = {
  pose: measurePose,
  motion: measureMotion,
  join: measureTransition,
  sequence: measureSequence,
  delivery: measureDelivery,
  receive: measureReceive,
  'ground-ball': measureGroundBall,
  hold: measureHold,
  contact: measureContact,
  route: measureRoute,
  bounce: measureBounce,
  snap: measureSnap,
  huddle: measureHuddle,
  redirect: measureRedirect,
  'double-contact': measureDoubleContact,
  landing: measureLanding,
  slide: measureSlide,
  'gather-and-release': measureReceiveAndDeliver,
  pivot: measureFootPivot,
  'over-reach': measureOverReach,
  'interrupted-contact': measureInterruptedContact,
};
const sports = { football: footballFitPlans, basketball: basketballFitPlans };
const output = {};
for (const [sport, plans] of Object.entries(sports)) {
  const player = openPlayer(sport);
  const trials = [];
  const unresolved = [];
  for (const [action, spec] of Object.entries(plans)) {
    function fitOne(take, suffix = '') {
      const { refs, ...overrides } = typeof take === 'string' ? { refs: take } : take;
      const takes = refs.split(' ').map(player);
      try {
        const measurements = solvers[spec.kind]({ ...spec, ...overrides }, takes);
        trials.push({
          id: sport + '-' + action + suffix,
          action,
          measured: true,
          clips: takes.map((take) => take.clip.key),
          kind: spec.kind,
          usage: spec.usage,
          measurements,
        });
        return true;
      } catch (error) {
        if (!(error instanceof assert.AssertionError)) throw error;
        unresolved.push({ action, refs, reason: error.message });
        return false;
      }
    }
    const resolved = spec.takes.some((take) => fitOne(take));
    if (resolved) spec.alternateTakes?.forEach((take, i) => fitOne(take, '-alternate-' + (i + 1)));
  }
  const passed = new Set(trials.map((trial) => trial.action));
  output[sport] = {
    method:
      'Candidate GLB animation tracks are evaluated on the high-detail player rig at 60 samples per second. These trials verify the stated pose, motion, or phase join in rig space.',
    trials,
    unresolved: unresolved.filter((item) => !passed.has(item.action)),
  };
  console.log(
    sport,
    passed.size + '/' + Object.keys(plans).length,
    'passed',
    output[sport].unresolved,
  );
  if (process.argv.includes('--write')) {
    fs.writeFileSync(
      fromRepo('docs/gameplay-motion-library/' + sport + '-measured-fit-review.json'),
      JSON.stringify(output[sport], null, 2) + '\n',
    );
  }
}
