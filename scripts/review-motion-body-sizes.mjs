#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Vector3 } from 'three';
import { atTimes, landmark, openSport } from './review-natural-motion-playback.mjs';

const dir = new URL('../docs/gameplay-motion-library/', import.meta.url);
const round = (x) => Number(x.toFixed(4));
const vec = (x) => x.toArray().map(round);
const from = (values) => new Vector3().fromArray(values);
const footY = (p) => Math.min(p.leftSole.y, p.rightSole.y);
const times = [-0.05, 0, 0.033, 0.067];

const sizes = {
  football: {
    standard: { model: 'models/high.glb', size: 1 },
    compact: { model: 'models/high.glb', size: 0.92, morph: 'morph_01' },
    large: { model: 'models/body-variant-high.glb', size: 1.08, morph: 'morph_03' },
  },
  basketball: {
    standard: { model: 'models/player-high.glb', size: 1 },
    compact: { model: 'models/player-high.glb', size: 0.92, morph: 'appearance_player_leanB_0' },
    large: { model: 'models/player-high.glb', size: 1.13, morph: 'appearance_player_thickB_0' },
  },
};

const aliases = {
  main: 'pelvis',
  Hips: 'pelvis',
  up_torso: 'chest',
  lhip: 'leftHip',
  rhip: 'rightHip',
  lwrist: 'leftHand',
  rwrist: 'rightHand',
  lknee: 'leftKnee',
  rknee: 'rightKnee',
  LArm: 'leftShoulder',
  RArm: 'rightShoulder',
  LFOOTBALL: 'leftGrip',
  RFOOTBALL: 'rightGrip',
  LHandBallSnap: 'leftGrip',
  RHandBallSnap: 'rightGrip',
};
function anchor(pose, names) {
  const points = names.map((name) => landmark(pose, aliases[name] ?? name));
  assert(points.every(Boolean), names.join('/'));
  return points.reduce((sum, x) => sum.add(x), new Vector3()).multiplyScalar(1 / points.length);
}

const actor = (key, time, yaw = 0, offset = [0, 0, 0]) => ({ key, time, yaw, offset });

function contactFixture(id, trial) {
  const m = trial.measurements;
  const keys = trial.clips;
  switch (trial.kind) {
    case 'contact':
      return {
        actors: [
          actor(keys[0], m.contactSeconds[0]),
          actor(keys[1], m.contactSeconds[1], m.secondActorYawRadians, m.secondActorRootOffsetM),
        ],
        relations: [[0, [m.reach], 1, [m.target]]],
      };
    case 'double-contact':
      return {
        actors: keys.map((key, i) => {
          const place = [{}, m.secondActor, m.targetActor][i];
          return actor(key, m.contactSeconds[i], place.yawRadians, place.rootOffsetM);
        }),
        relations:
          id === 'block.double-team'
            ? [
                [0, ['leftHand'], 2, ['leftShoulder']],
                [2, ['rightShoulder'], 1, ['rightHand']],
              ]
            : [
                [0, ['rightHand'], 2, ['chest']],
                [2, ['rightShoulder'], 1, ['leftHand']],
              ],
      };
    case 'over-reach':
      return {
        actors: [
          actor(keys[0], m.armClearanceSeconds),
          actor(keys[1], m.blockerSampleSeconds, m.blockerYawRadians, m.blockerRootOffsetM),
        ],
        relations: [[0, ['rightGrip'], 1, ['leftShoulder']]],
      };
    case 'interrupted-contact':
      return {
        actors: [
          actor(keys[1], m.defenderContactSeconds),
          actor(keys[2], m.reactionEntrySeconds, m.reactionYawRadians, m.reactionRootOffsetM),
        ],
        relations: [[0, ['leftHand', 'rightHand'], 1, ['chest']]],
      };
    default:
      const offset = trial.secondActorOffsetM ?? trial.secondParticipantOffsetM;
      if (trial.participants?.length !== 2 || !offset || !trial.participants.every((p) => p.anchor))
        return null;
      return {
        actors: trial.participants.map((p, i) =>
          actor(p.key, p.sampleSeconds, p.yawRadians, i === 1 ? offset : undefined),
        ),
        relations: [[0, trial.participants[0].anchor, 1, trial.participants[1].anchor]],
      };
  }
}

function sample(catalog, place, profile, floor, clocks) {
  const shape = sizes[catalog.sport][profile];
  const offset = [...place.offset];
  offset[1] += floor * (1 - shape.size);
  return atTimes(
    catalog.clip(place.key),
    catalog.model('player', shape.model),
    clocks.map((dt) => dt + place.time),
    { ...shape, yaw: place.yaw, offset },
  );
}

function armTarget(pose, side, heightDelta) {
  const shoulder = pose[side + 'Shoulder'];
  const elbow = pose[side + 'Elbow'];
  const wrist = pose[side + 'Hand'];
  const upper = shoulder.distanceTo(elbow);
  const lower = elbow.distanceTo(wrist);
  const target = wrist.clone().setY(wrist.y + heightDelta);
  const direction = target.clone().sub(shoulder);
  const distance = direction.length();
  const reach = Math.max(
    Math.abs(upper - lower) + 0.003,
    Math.min(distance, upper + lower - 0.004),
  );
  if (distance < 0.001 || Math.abs(heightDelta) > 0.31) return null;
  direction.multiplyScalar(1 / distance);
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const away = elbow.clone().sub(shoulder);
  away.addScaledVector(direction, -away.dot(direction));
  if (away.lengthSq() < 1e-5) return null;
  const bend = Math.sqrt(Math.max(0, upper * upper - along * along));
  const reachedWrist = shoulder.clone().addScaledVector(direction, reach);
  return {
    adjustment: reachedWrist.clone().sub(wrist),
    wrist: reachedWrist,
    elbow: shoulder
      .clone()
      .addScaledVector(direction, along)
      .addScaledVector(away.normalize(), bend),
  };
}

function elbowTarget(pose, side, heightDelta) {
  const shoulder = pose[side + 'Shoulder'];
  const elbow = pose[side + 'Elbow'];
  const wrist = pose[side + 'Hand'];
  const upper = shoulder.distanceTo(elbow);
  const lower = elbow.distanceTo(wrist);
  const axis = wrist.clone().sub(shoulder);
  const length = axis.length();
  if (length < 0.01) return null;
  axis.multiplyScalar(1 / length);
  const along = (upper * upper - lower * lower + length * length) / (2 * length);
  const radius = Math.sqrt(Math.max(0, upper * upper - along * along));
  const center = shoulder.clone().addScaledVector(axis, along);
  const target = elbow
    .clone()
    .setY(elbow.y + heightDelta)
    .sub(center);
  target.addScaledVector(axis, -axis.dot(target));
  if (radius < 0.008 || target.lengthSq() < 1e-6) return null;
  const reached = center.add(target.setLength(radius));
  return { adjustment: reached.clone().sub(elbow), wrist, elbow: reached };
}

function adjustArms(samples, reachActor, names, frame, y, offset) {
  if (Math.abs(y) < 0.005) return null;
  const matches = names.map((name) =>
    /^(left|right)(Hand|Grip|Elbow)$/.exec(aliases[name] ?? name),
  );
  if (!matches.every(Boolean)) return null;
  const arms = matches.map(([, side, region]) =>
    region === 'Elbow'
      ? elbowTarget(samples[reachActor][frame], side, y)
      : armTarget(samples[reachActor][frame], side, y),
  );
  if (arms.some((arm) => !arm)) return null;
  const shift = arms
    .reduce((sum, arm) => sum.add(arm.adjustment), new Vector3())
    .multiplyScalar(1 / arms.length);
  return {
    shift,
    targets: matches.map(([, side], i) => ({
      side,
      wristM: vec(arms[i].wrist.clone().add(offset)),
      elbowM: vec(arms[i].elbow.clone().add(offset)),
    })),
  };
}

function heightBand(pose, names, detail) {
  const [name] = names.map((part) => aliases[part] ?? part);
  const at = anchor(pose, names).y;
  if (
    (names.length === 1 && name === 'chest') ||
    (names.includes('LArm') && names.includes('RArm'))
  ) {
    // This is a torso-to-torso contact surface, sampled from the upper hips to the pads.
    return [Math.min(at, pose.pelvis.y + 0.075), at + (detail === 'charge' ? 0.09 : 0.045)];
  }
  if (names.length === 1 && /^(left|right)Shoulder$/.test(name)) {
    const side = name.replace('Shoulder', '');
    return [Math.min(at, pose[side + 'Elbow'].y + 0.05), at + 0.055];
  }
  if (name === 'pelvis') return [at - 0.045, at + 0.085];
  return [at, at];
}

function fitPlacement(catalog, fixture, bodies, reference, floor, action, cueOffsets = []) {
  const samples = fixture.actors.map((p, i) =>
    sample(catalog, { ...p, time: p.time + (cueOffsets[i] ?? 0) }, bodies[i], floor, times),
  );
  const shift = samples.map((frames, i) => {
    const previous = Math.min(...reference[i].map(footY));
    const now = Math.min(...frames.map(footY));
    const target = now > floor + 0.16 ? previous : Math.max(previous, floor - 0.065);
    return new Vector3(0, Math.max(-0.035, Math.min(0.2, target - now)), 0);
  });
  const relative = (frames, a, name, b, target, frame) =>
    anchor(frames[a][frame], name).sub(anchor(frames[b][frame], target));
  const contact = fixture.relations.map(([a, name, b, target]) => {
    const expected = relative(reference, a, name, b, target, 1);
    const actual = relative(samples, a, name, b, target, 1);
    const offset = actual.clone().add(shift[a]).sub(shift[b]).sub(expected).setY(0);
    shift[b].add(offset);
    if (action === 'rush.swim') {
      const headError = times.map((_, i) =>
        samples[b][i].head.clone().add(shift[b]).sub(samples[a][i].head).sub(shift[a]),
      );
      const candidates = [0, 0.06, 0.12, 0.18, 0.24, 0.3, 0.36].flatMap((distance) =>
        Array.from({ length: 12 }, (_, i) => {
          const yaw = (i * Math.PI) / 6;
          const correction = new Vector3(distance * Math.sin(yaw), 0, distance * Math.cos(yaw));
          const clearance = Math.min(
            ...headError.map((head) => head.clone().add(correction).length()),
          );
          return { correction, clearance, distance };
        }),
      );
      const chosen =
        candidates.find((item) => item.clearance >= 0.29) ??
        candidates.reduce((a, b) => (a.clearance >= b.clearance ? a : b));
      shift[b].add(chosen.correction);
      const wristClearance =
        anchor(samples[a][1], name).y + shift[a].y - anchor(samples[b][1], target).y - shift[b].y;
      return {
        actors: [a, b],
        anchors: [name, target],
        rawCueDriftM: round(actual.distanceTo(expected)),
        gripOverShoulderM: round(wristClearance),
        headClearanceM: round(chosen.clearance),
      };
    }
    function review(i) {
      const wanted = relative(reference, a, name, b, target, i);
      const current = relative(samples, a, name, b, target, i).add(shift[a]).sub(shift[b]);
      const difference = wanted.clone().sub(current);
      const details = action.startsWith('contact.charge') ? 'charge' : null;
      const firstBand = heightBand(samples[a][i], name, details);
      const secondBand = heightBand(samples[b][i], target, details);
      const lowest = firstBand[0] + shift[a].y - secondBand[1] - shift[b].y;
      const highest = firstBand[1] + shift[a].y - secondBand[0] - shift[b].y;
      const fittedBandY = Math.min(highest, Math.max(lowest, wanted.y));
      const armDelta = wanted.y - fittedBandY;
      const options = [0, 0.25, 0.5, 0.75, 1]
        .map((proportion) => {
          const first = adjustArms(samples, a, name, i, armDelta * proportion, shift[a]);
          const second = adjustArms(samples, b, target, i, armDelta * (proportion - 1), shift[b]);
          const residual = current.clone().setY(fittedBandY).sub(wanted);
          if (first) residual.add(first.shift);
          if (second) residual.sub(second.shift);
          const armTargets = [
            [a, first],
            [b, second],
          ].flatMap(([actor, move]) => (move ? [{ actor, targets: move.targets }] : []));
          return { magnitude: residual.length(), armTargets };
        })
        .sort((a, b) => a.magnitude - b.magnitude);
      const { magnitude, armTargets } = options[0];
      return {
        magnitude,
        armTargets,
        rawHeightDifference: Math.abs(difference.y),
        contactHeightBand: [lowest, highest].map(round),
      };
    }
    const tested = times.map((_, i) => review(i));
    const atCue = tested[1];
    return {
      actors: [a, b],
      anchors: [name, target],
      rawCueDriftM: round(actual.distanceTo(expected)),
      adjustedCueDriftM: round(atCue.magnitude),
      contactWindowDriftM: round(Math.max(...tested.map((test) => test.magnitude))),
      measuredVerticalOffsetM: round(atCue.rawHeightDifference),
      contactHeightBandM: atCue.contactHeightBand,
      ...(tested.some((test) => test.armTargets.length)
        ? {
            armTargets: tested.flatMap((test, i) =>
              test.armTargets.map((arm) => ({ secondsFromCue: times[i], ...arm })),
            ),
          }
        : {}),
    };
  });
  const pairs = samples.flatMap((_, a) => samples.flatMap((_b, b) => (a < b ? [[a, b]] : [])));
  const spacing = (key, flat) =>
    Math.min(
      ...pairs.flatMap(([a, b]) =>
        times.map((_, i) => {
          const p = samples[a][i][key].clone().add(shift[a]).sub(samples[b][i][key]).sub(shift[b]);
          return flat ? Math.hypot(p.x, p.z) : p.length();
        }),
      ),
    );
  const pelvis = spacing('pelvis', true);
  const head = spacing('head', false);
  const originalFloor = Math.min(...reference.flat().map(footY)) - floor;
  const adjustedFloor =
    Math.min(...samples.flatMap((sequence, i) => sequence.map((p) => footY(p) + shift[i].y))) -
    floor;
  const needsReview =
    contact.some(
      (r) =>
        r.adjustedCueDriftM > 0.13 || r.contactWindowDriftM > 0.2 || r.gripOverShoulderM < 0.12,
    ) ||
    head < 0.22 ||
    pelvis < 0.32 ||
    adjustedFloor < -0.1;
  return {
    bodies,
    rootCorrectionsM: shift.map(vec),
    contact,
    ...(cueOffsets.some(Boolean) ? { cueOffsetsSeconds: cueOffsets } : {}),
    baselineLowestSoleRelativeToFloorM: round(originalFloor),
    adjustedLowestSoleRelativeToFloorM: round(adjustedFloor),
    nearestHeadLandmarksM: round(head),
    nearestPelvisLandmarksM: round(pelvis),
    status: needsReview ? 'needs-placement-review' : 'within-landmark-tolerance',
  };
}

function tunePlacement(catalog, fixture, bodies, reference, floor, action) {
  const baseline = fitPlacement(catalog, fixture, bodies, reference, floor, action);
  if (baseline.status !== 'needs-placement-review' || bodies.length !== 2 || action === 'rush.swim')
    return baseline;
  const offsets =
    action === 'reaction.high-five'
      ? [0, -0.12, 0.12, -0.24, 0.24, -0.45, 0.45, -0.6, 0.6]
      : [0, -0.05, 0.05, -0.1, 0.1, -0.16, 0.16, -0.22, 0.22];
  const score = (fit) =>
    Math.max(...fit.contact.map((t) => t.adjustedCueDriftM + t.contactWindowDriftM * 0.35));
  let best = baseline;
  for (const a of offsets)
    for (const b of offsets) {
      if (a === 0 && b === 0) continue;
      const tested = fitPlacement(catalog, fixture, bodies, reference, floor, action, [a, b]);
      if (tested.status === 'within-landmark-tolerance') return tested;
      if (score(tested) < score(best)) best = tested;
    }
  return best;
}

function ballFixture(trial) {
  const m = trial.measurements ?? trial;
  const key = trial.clips?.[0];
  const cue = m.releaseSeconds ?? m.catchSeconds ?? m.redirectSeconds ?? m.takeSeconds;
  const hand = m.hand ?? m.releaseHand ?? m.grip;
  const start = m.launchM ?? m.catchM ?? m.contactM ?? m.contactGripM;
  if (!key || !start || !Number.isFinite(cue) || !['left', 'right', 'both'].includes(hand))
    return null;
  return {
    key,
    cue,
    grip: hand === 'both' ? ['leftGrip', 'rightGrip'] : [hand + 'Grip'],
    start,
    target: m.destinationM ?? m.rimM,
    flight: m.flightSeconds ?? m.secondsToRim ?? m.outgoingSeconds,
    rim: Boolean(m.rimM || m.rimEntryDownwardMps || m.rimTarget),
  };
}

function fitBall(catalog, fixture, floor) {
  const player = actor(fixture.key, fixture.cue);
  const reference = anchor(sample(catalog, player, 'standard', floor, [0])[0], fixture.grip);
  return Object.keys(sizes[catalog.sport]).map((profile) => {
    const grip = anchor(sample(catalog, player, profile, floor, [0])[0], fixture.grip);
    const delta = grip.sub(reference);
    const start = from(fixture.start).add(delta);
    const result = { profile, cueM: vec(start), displacementM: vec(delta) };
    if (!fixture.target || !fixture.flight) return result;
    const velocity = from(fixture.target)
      .sub(start)
      .multiplyScalar(1 / fixture.flight);
    velocity.y += (9.81 * fixture.flight) / 2;
    return {
      ...result,
      fixedTargetM: fixture.target,
      launchVelocityMps: vec(velocity),
      seconds: fixture.flight,
      ...(fixture.rim ? { entryDownwardMps: round(9.81 * fixture.flight - velocity.y) } : {}),
    };
  });
}

function gravityLaunch(start, target, seconds) {
  const velocity = target
    .clone()
    .sub(start)
    .multiplyScalar(1 / seconds);
  velocity.y += (9.81 * seconds) / 2;
  return velocity;
}

function coupledBallFixture(trial) {
  const m = trial.measurements;
  if (trial.kind === 'snap') {
    return {
      roles: [
        actor(trial.clips[0], m.releaseSeconds),
        actor(trial.clips[1], m.receiveSeconds, m.receiverYawRadians, m.receiverRootOffsetM),
      ],
      grips: [['rightGrip'], ['leftGrip', 'rightGrip']],
      start: m.launchM,
      target: m.receiveM,
      seconds: m.flightSeconds,
    };
  }
  if (trial.kind === 'bounce') {
    const hand = [m.hand + 'Grip'];
    const [key] = trial.clips;
    const seconds = m.returnToHandSeconds - m.releaseSeconds;
    const up = m.returnToHandSeconds - m.floorTouchSeconds;
    const target = from(m.bouncePointM).addScaledVector(from(m.reboundVelocityMps), up);
    target.y -= (9.81 * up * up) / 2;
    return {
      roles: [actor(key, m.releaseSeconds), actor(key, m.returnToHandSeconds)],
      grips: [hand, hand],
      start: m.launchM,
      target: vec(target),
      sameActor: true,
      seconds,
      bounceY: m.bouncePointM[1],
      bounceClock: m.floorTouchSeconds - m.releaseSeconds,
    };
  }
  if (trial.flightSeconds && trial.receiverOffsetM && trial.participants?.length === 2) {
    const [source, receive] = trial.participants;
    return {
      roles: [
        actor(source.key, source.clipSampleSeconds),
        actor(
          receive.key,
          receive.clipSampleSeconds,
          trial.receiverYawRadians,
          trial.receiverOffsetM,
        ),
      ],
      grips: [
        trial.trialBouncePositionM ? ['leftGrip', 'rightGrip'] : ['rightGrip'],
        ['leftGrip', 'rightGrip'],
      ],
      start: trial.trialLaunchPositionM,
      target: trial.catchPointM,
      seconds: trial.flightSeconds,
      bounceY: trial.trialBouncePositionM?.[1],
      bounceClock: trial.bounceAfterReleaseSeconds,
    };
  }
  return null;
}

function fitCoupledBall(catalog, fixture, floor) {
  const { roles, seconds, bounceY, bounceClock } = fixture;
  const archived = [from(fixture.start), from(fixture.target)];
  const grip = (i, profile) =>
    anchor(sample(catalog, roles[i], profile, floor, [0])[0], fixture.grips[i]);
  const baseline = roles.map((_, i) => grip(i, 'standard'));
  const combinations = fixture.sameActor
    ? [
        ['standard', 'standard'],
        ['compact', 'compact'],
        ['large', 'large'],
      ]
    : [
        ['standard', 'standard'],
        ['compact', 'large'],
        ['large', 'compact'],
        ['large', 'large'],
      ];
  return combinations.map((bodies) => {
    const [start, target] = roles.map((_, i) =>
      archived[i].clone().add(grip(i, bodies[i]).sub(baseline[i])),
    );
    const result = { bodies, startM: vec(start), targetM: vec(target), seconds: round(seconds) };
    if (!Number.isFinite(bounceClock))
      return { ...result, launchVelocityMps: vec(gravityLaunch(start, target, seconds)) };
    const plans = [-0.025, -0.0125, 0, 0.0125, 0.025]
      .map((delta) => {
        const down = bounceClock + delta;
        const up = seconds - down;
        const bounce = start
          .clone()
          .lerp(target, down / seconds)
          .setY(bounceY);
        const launch = gravityLaunch(start, bounce, down);
        const rebound = gravityLaunch(bounce, target, up);
        const restitution = rebound.y / (9.81 * down - launch.y);
        return { down, bounce, launch, rebound, restitution, delta };
      })
      .filter((plan) => plan.launch.y < -0.1 && plan.rebound.y > 0);
    const fixed = plans.find(
      (plan) => plan.delta === 0 && plan.restitution >= 0.45 && plan.restitution <= 0.94,
    );
    const plan =
      fixed ??
      plans.sort((a, b) => Math.abs(a.restitution - 0.72) - Math.abs(b.restitution - 0.72))[0];
    assert(plan, 'No grounded bounce for ' + roles[0].key);
    return {
      ...result,
      launchVelocityMps: vec(plan.launch),
      bounceAfterReleaseSeconds: round(plan.down),
      bouncePointM: vec(plan.bounce),
      reboundVelocityMps: vec(plan.rebound),
      effectiveRestitution: round(plan.restitution),
    };
  });
}

function describe(catalog, label, shape) {
  const model = catalog.model('player', shape.model);
  model.reset();
  const head = model.points.head.getWorldPosition(new Vector3()).y;
  const sole = Math.min(model.foot('left', shape.morph).y, model.foot('right', shape.morph).y);
  return {
    label,
    ...shape,
    soleToHeadLandmarkM: round((head - sole) * shape.size),
    sampledChestWidthM: round(model.chestWidth(shape.morph) * shape.size),
  };
}

for (const sport of ['football', 'basketball']) {
  const catalog = openSport(sport);
  const floor = JSON.parse(fs.readFileSync(new URL(sport + '-playback-review.json', dir))).footRig
    .standingFloorM;
  const contact = [];
  const balls = [];
  const ballTransfers = [];
  for (const a of catalog.actions.filter((action) => action.role === 'player')) {
    const chosen = catalog.trial(a.fits[0]);
    const fixture = contactFixture(a.id, chosen);
    if (fixture) {
      const reference = fixture.actors.map((p) => sample(catalog, p, 'standard', floor, times));
      const combinations =
        fixture.actors.length === 2
          ? [
              ['standard', 'standard'],
              ['compact', 'large'],
              ['large', 'compact'],
              ['large', 'large'],
            ]
          : [
              ['standard', 'standard', 'standard'],
              ['compact', 'large', 'large'],
              ['large', 'compact', 'compact'],
              ['large', 'large', 'large'],
            ];
      const placements = combinations.map((roles) => {
        const selected = tunePlacement(catalog, fixture, roles, reference, floor, a.id);
        if (selected.status === 'within-landmark-tolerance') return selected;
        for (const fit of a.fits.slice(1)) {
          const candidate = contactFixture(a.id, catalog.trial(fit));
          if (candidate?.actors.length !== roles.length) continue;
          const baseline = candidate.actors.map((p) =>
            sample(catalog, p, 'standard', floor, times),
          );
          const checked = tunePlacement(catalog, candidate, roles, baseline, floor, a.id);
          if (checked.status === 'within-landmark-tolerance')
            return { ...checked, fit: fit.id, ...candidate };
        }
        return selected;
      });
      contact.push({ action: a.id, fit: chosen.id, ...fixture, placements });
    }
    const transfer = coupledBallFixture(chosen);
    if (transfer) {
      ballTransfers.push({
        action: a.id,
        fit: chosen.id,
        gripClocks: transfer.roles.map(({ key, time }) => ({ key, seconds: time })),
        profiles: fitCoupledBall(catalog, transfer, floor),
      });
    } else {
      const ball = ballFixture(chosen);
      if (ball)
        balls.push({
          action: a.id,
          fit: chosen.id,
          grip: ball.grip,
          cueSeconds: ball.cue,
          profiles: fitBall(catalog, ball, floor),
        });
    }
  }
  const output = {
    sport,
    floorReferenceM: floor,
    method:
      'Compact, standard and large bodies replay the fitted contacts at authored speed on the existing GLBs. The mixed-size placements preserve the reference contact offset and adjust the root to limit added floor penetration. Contact clearance measures landmarks around the cue. Ball cues follow the measured grip difference while preserving the target and flight time where available.',
    sizes: Object.entries(sizes[sport]).map(([label, shape]) => describe(catalog, label, shape)),
    contact,
    balls,
    ballTransfers,
  };
  if (process.argv.includes('--write'))
    fs.writeFileSync(
      new URL(sport + '-body-size-review.json', dir),
      JSON.stringify(output, null, 2) + '\n',
    );
  console.log(
    sport,
    contact.length + ' contact fixtures',
    balls.length + ' ball cues',
    ballTransfers.length + ' ball transfers',
    contact
      .filter((r) => r.placements.some((v) => v.status === 'needs-placement-review'))
      .map((r) => r.action),
  );
}
