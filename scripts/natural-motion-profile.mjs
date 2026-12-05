import { basketballActions, footballActions } from './natural-motion-actions.mjs';

const round = (value) => Number(value.toFixed(3));
const dotDirection = ([right, , back]) => {
  if (Math.hypot(right, back) < 0.15) return 'limited';
  if (Math.abs(right) > Math.abs(back) * 1.5) return right > 0 ? 'right' : 'left';
  if (Math.abs(back) > Math.abs(right) * 1.5) return back > 0 ? 'backward' : 'forward';
  return `${back > 0 ? 'backward' : 'forward'}-${right > 0 ? 'right' : 'left'}`;
};

function poseFeatures(pose) {
  if (!pose.pelvis || !pose.head || !pose.leftFoot || !pose.rightFoot) return null;
  const hip = pose.pelvis[1];
  const floor = Math.min(pose.leftFoot[1], pose.rightFoot[1]);
  const headRise = pose.head[1] - hip;
  const hipRise = hip - floor;
  const posture =
    hipRise < 0.3 && headRise < 0.4
      ? 'ground-level'
      : headRise < 0.31
        ? 'folded'
        : hipRise < 0.67
          ? 'low'
          : 'upright';
  return {
    posture,
    headAboveHipsM: round(headRise),
    hipsAboveLowerAnkleM: round(hipRise),
    stanceWidthM: round(Math.abs(pose.leftFoot[0] - pose.rightFoot[0])),
    footLead:
      Math.abs(pose.leftFoot[2] - pose.rightFoot[2]) < 0.09
        ? 'even-depth'
        : pose.leftFoot[2] < pose.rightFoot[2]
          ? 'left'
          : 'right',
  };
}

const travelPace = (pathM, speed) => {
  if (pathM < 0.15 || speed < 0.16) return 'stationary';
  if (speed < 1.9) return 'slow';
  if (speed < 3.7) return 'moderate';
  if (speed < 6.5) return 'fast';
  return 'very-fast';
};

function styleForm(clip) {
  const { rmsDifferenceM, maxJointOrientationDifferenceDegrees } = clip.measurements.endpointPose;
  if (clip.constantSkeletalTracks) return 'fixed-pose';
  if (clip.loop === true) return 'declared-cycle';
  if (rmsDifferenceM < 0.055 && maxJointOrientationDifferenceDegrees < 28) return 'near-closed';
  return 'one-way';
}

const ankleWindows = (windows) =>
  Object.fromEntries(
    ['left', 'right'].flatMap((side) => {
      const intervals = windows[side]?.intervalsSeconds;
      return intervals?.length ? [[side, intervals.map((v) => v.map(round))]] : [];
    }),
  );

export function naturalProfile(clip) {
  const m = clip.measurements;
  const motion = m.horizontalTravel;
  const stable = m.heading.initialReliable && m.heading.reliableSampleFraction >= 0.8;
  const headingChange = stable ? round(m.heading.changeDegrees) : null;
  const direction = stable ? dotDirection(motion.netInInitialBodyFrameM) : null;
  const pace = travelPace(motion.pathLengthM, motion.meanSpeedMps);
  return {
    form: styleForm(clip),
    pace,
    direction,
    headingChange,
    entry: poseFeatures(m.endpointPose.start),
    exit: poseFeatures(m.endpointPose.end),
    heightChangeM: m.pelvisHeightM ? round(m.pelvisHeightM.end - m.pelvisHeightM.start) : null,
    wristElevationM: Object.fromEntries(
      Object.entries(m.hands).map(([side, hand]) => [
        side,
        [round(hand.heightAbovePelvisM.min), round(hand.heightAbovePelvisM.max)],
      ]),
    ),
    ...(m.handSeparationM
      ? {
          handSeparationM: [round(m.handSeparationM.min), round(m.handSeparationM.max)],
        }
      : {}),
    lowAnkleWindows: ankleWindows(m.lowFootSpeedWindows),
  };
}

function resolveKey(sport, lead) {
  const [bank, id] = lead.split('/');
  return sport === 'football'
    ? `football/body-${bank}/player/sequence_${id}`
    : `basketball/${bank}/player/${id}`;
}

const actionDefinitions = { football: footballActions, basketball: basketballActions };

function matchingPace(entry, id) {
  const { pace, direction, headingChange } = entry.naturalProfile;
  switch (id) {
    case 'movement.idle':
      return pace === 'stationary';
    case 'movement.walk':
      return pace === 'slow' || entry.descriptionTags.includes('walking');
    case 'movement.jog':
      return pace === 'moderate';
    case 'movement.run':
      return pace === 'fast' || pace === 'moderate';
    case 'movement.sprint':
      return pace === 'very-fast';
    case 'movement.backpedal':
      return direction?.startsWith('backward') && Math.abs(headingChange) <= 30;
    case 'movement.shuffle':
    case 'movement.defensive-slide':
      return (direction === 'left' || direction === 'right') && Math.abs(headingChange) <= 40;
    case 'movement.spin':
    case 'carry.spin':
    case 'dribble.spin':
      return headingChange !== null && Math.abs(headingChange) >= 250;
    default:
      return true;
  }
}

function uniqueExact(entries, excludedGroups = []) {
  const seen = new Set(excludedGroups);
  return entries.filter((entry) => {
    if (seen.has(entry.exactGroup)) return false;
    seen.add(entry.exactGroup);
    return true;
  });
}

export function naturalActionsFor(sport, entries, fittedActions) {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const staffActions = Object.values(fittedActions).flatMap((trials) => {
    const { action, description, role, target } = trials[0];
    return role ? [[action, description, '', '', '', role, target]] : [];
  });
  const definitions = [...actionDefinitions[sport], ...staffActions];
  const knownIds = new Set(definitions.map(([id]) => id));
  if (knownIds.size !== definitions.length) throw new Error(`Duplicate natural action: ${sport}`);
  for (const id of Object.keys(fittedActions)) {
    if (!knownIds.has(id)) throw new Error(`Unknown natural action in fit review: ${id}`);
  }
  return definitions.map(([id, description, leads, matches, context, role = 'player', target]) => {
    const fit = fittedActions[id] ?? [];
    const leadKeys = leads ? leads.split(' ').map((lead) => resolveKey(sport, lead)) : [];
    const keys = [...new Set([...fit.flatMap((trial) => trial.clips), ...leadKeys])];
    const named = keys.map((key) => {
      const entry = byKey.get(key);
      if (!entry || entry.role !== role) throw new Error(`Wrong clip role for ${id}: ${key}`);
      return entry;
    });
    const all = matches.split(' ').filter(Boolean);
    const components = entries.filter(
      (entry) =>
        all.length &&
        entry.role === role &&
        matchingPace(entry, id) &&
        entry.actionCandidates.some(([match]) => all.includes(match)),
    );
    const candidateKeys = uniqueExact(named).map((entry) => entry.key);
    const componentKeys = uniqueExact(
      components,
      named.map((entry) => entry.exactGroup),
    ).map((entry) => entry.key);
    return {
      id,
      description,
      role,
      ...(target ? { target } : {}),
      evidence: fit.length
        ? fit.some((trial) => !trial.measured && !trial.adapted)
          ? 'previewed'
          : fit.some((trial) => !trial.measured)
            ? 'adapted-preview'
            : 'measured-fit'
        : candidateKeys.length
          ? 'candidate'
          : componentKeys.length
            ? 'component'
            : 'needs-motion',
      candidateKeys,
      componentKeys,
      ...(fit.length ? { fits: fit.map(({ id, file }) => ({ id, file })) } : {}),
      ...(context ? { context } : {}),
    };
  });
}
