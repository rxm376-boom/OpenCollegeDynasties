import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { evaluator, heading, readGlb, tracksFor } from './asset-motion-inventory.mjs';
import { openReviewModel } from './motion-review-geometry.mjs';
import { localTypescript } from './read-project-ts.mjs';
import { fileURLToPath } from 'node:url';

const assets = new URL('../public/assets/players/basketball/', import.meta.url);
const docs = new URL('../docs/gameplay-motion-library/', import.meta.url);
const source = (name) => JSON.parse(readFileSync(new URL(name + '.json', docs), 'utf8'));
const { RIM_HEIGHT } = localTypescript(
  fileURLToPath(new URL('../lib/dynasty/live/hoops.ts', import.meta.url)),
);
const hz = 60;
const planted = 0.06;
const rimClearance = 0.14;
const maximumDunkLift = 0.93;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (value) => Number(value.toFixed(4));
const angle = (value) => Math.atan2(Math.sin(value), Math.cos(value));
const degrees = (value) => round((value * 180) / Math.PI);
const phases = (clip, ...names) => clip.entry.phases.some((phase) => names.includes(phase));
const isDunk = (clip) => clip.entry.library.startsWith('dunking');
const hasLayupClue = (clip) =>
  clip.entry.naturalActions?.candidates?.some((name) =>
    /finish\.(layup|reverse-layup|finger-roll)/.test(name),
  );

const catalog = JSON.parse(readFileSync(new URL('catalog.json', assets), 'utf8'));
const { entries } = source('basketball');
const reviewed = source('basketball-natural-fit-review').trials;
const measured = source('basketball-measured-fit-review').trials;
const known = new Map();
for (const fit of [...reviewed, ...measured]) {
  if (
    !/^finish\.(?:layup|one-hand-dunk|two-hand-dunk|alley-oop-dunk|reverse-layup|finger-roll|putback)$/.test(
      fit.action,
    )
  )
    continue;
  const cue = reviewed.includes(fit)
    ? { key: fit.clips[1], seconds: fit.releaseSeconds, hand: fit.releaseHand }
    : {
        key: fit.clips[0],
        seconds: fit.measurements?.releaseSeconds ?? fit.measurements?.redirectSeconds,
        hand: fit.measurements?.hand,
      };
  if (cue.key && Number.isFinite(cue.seconds)) {
    const list = known.get(cue.key) ?? [];
    list.push({ ...cue, action: fit.action.slice('finish.'.length), fit: fit.id });
    known.set(cue.key, list);
  }
}
const bySource = new Map(
  entries
    .filter((entry) => entry.role === 'player')
    .map((entry) => [entry.file + '#' + entry.clip, entry]),
);
const byKey = new Map();
const model = openReviewModel(
  'basketball',
  'player',
  new URL(catalog.defaultModels.player, assets),
);
const { points } = model;

function measure(entry, glb, animation, window) {
  model.reset();
  const tracks = tracksFor(glb, animation);
  const sourceDuration = Math.max(...tracks.map(({ times }) => times.at(-1)));
  assert(Math.abs(sourceDuration - entry.seconds) < 0.001, entry.key + ' duration changed');
  const from = window?.from ?? 0;
  const to = Math.min(window?.to ?? sourceDuration, sourceDuration);
  assert(from >= 0 && to > from && (window?.to ?? to) <= sourceDuration + 0.0001, entry.key);
  const duration = to - from;
  const sample = evaluator(model, points, points.pelvis, tracks);
  const times = Array.from({ length: Math.ceil(duration * hz - 1e-4) }, (_, i) => i / hz);
  for (const { seconds } of known.get(entry.key) ?? []) {
    if (from <= seconds && seconds <= to + 0.0001) times.push(Math.min(seconds - from, duration));
  }
  if (window?.contact !== undefined) times.push(Math.min(window.contact - from, duration));
  times.push(duration);
  const frames = [...new Set(times)]
    .sort((a, b) => a - b)
    .map((time) => {
      const pose = sample(from + time);
      const left = model.foot('left');
      const right = model.foot('right');
      const handLeft = pose.leftBallGrip;
      const handRight = pose.rightBallGrip;
      const yaw = heading(pose);
      const forward = (hand) =>
        (hand.x - pose.pelvis.x) * Math.cos(yaw + Math.PI / 2) +
        (hand.z - pose.pelvis.z) * Math.sin(yaw + Math.PI / 2);
      const wristRoll = (hand) => {
        const wrist = pose[hand + 'Hand'];
        const palm = pose[hand + 'BallGrip'].clone().sub(wrist).normalize();
        const forearm = wrist
          .clone()
          .sub(pose[hand + 'Elbow'])
          .normalize();
        return {
          forward: palm.x * Math.cos(yaw + Math.PI / 2) + palm.z * Math.sin(yaw + Math.PI / 2),
          forearmY: forearm.y,
        };
      };
      return {
        time,
        root: pose.pelvis,
        yaw,
        sole: Math.min(left.y, right.y),
        leftSole: left.y,
        rightSole: right.y,
        grip: {
          left: { point: handLeft, forward: forward(handLeft) },
          right: { point: handRight, forward: forward(handRight) },
          both: {
            point: handLeft.clone().lerp(handRight, 0.5),
            forward: (forward(handLeft) + forward(handRight)) / 2,
          },
        },
        separation: handLeft.distanceTo(handRight),
        headY: pose.head.y,
        headOverRoot: pose.head.y - pose.pelvis.y,
        ...(window && { wristRoll: { left: wristRoll('left'), right: wristRoll('right') } }),
      };
    });
  return {
    entry,
    from,
    to,
    duration,
    frames,
    first: frames[0],
    last: frames.at(-1),
    startPose: sample(from),
    endPose: sample(to),
  };
}

const requested = new Set(
  entries
    .filter(
      (e) =>
        e.role === 'player' &&
        (e.library.startsWith('dunking') ||
          ['shooting', 'jumping'].includes(e.library) ||
          known.has(e.key)),
    )
    .map((e) => e.file),
);
for (const file of [...requested].sort()) {
  const glb = readGlb(new URL(file, assets));
  for (const animation of glb.doc.animations) {
    const entry = bySource.get(file + '#' + animation.name);
    assert(entry, file + '#' + animation.name + ' is missing from the inventory');
    byKey.set(entry.key, measure(entry, glb, animation));
  }
}

const bodyJoinLimit = 0.01;
const handFootJoinLimit = 0.015;
const nativeBodyJoinLimit = 0.045;
const nativeHandFootJoinLimit = 0.065;
const yawJoinLimit = Math.PI / 30;
const verticalJoinLimit = 0.08;
const next = new Map();
const previous = new Map();
function addJoin(link, native = false) {
  const a = byKey.get(link.from);
  const b = byKey.get(link.to);
  if (!a || !b || a.entry.constantPose || b.entry.constantPose || isDunk(a) !== isDunk(b)) return;
  const verticalM = Math.abs(a.last.root.y - b.first.root.y);
  const yaw = Math.abs(angle(a.last.yaw - b.first.yaw));
  if (
    verticalM > verticalJoinLimit ||
    yaw > yawJoinLimit ||
    link.bodyRmsM > (native ? nativeBodyJoinLimit : bodyJoinLimit) ||
    Math.max(link.handRmsM, link.footRmsM) > (native ? nativeHandFootJoinLimit : handFootJoinLimit)
  )
    return;
  const joined = {
    ...link,
    native,
    verticalM: round(verticalM),
    yawDegrees: degrees(yaw),
    cost: link.bodyRmsM + link.footRmsM + link.handRmsM + verticalM * 0.2 + yaw * 0.02,
  };
  if (!next.has(link.from)) next.set(link.from, []);
  if (!previous.has(link.to)) previous.set(link.to, []);
  next.get(link.from).push(joined);
  previous.get(link.to).push(joined);
}
for (const link of source('basketball-phase-links').links) addJoin(link);

const bodyNames = [
  'head',
  'leftShoulder',
  'rightShoulder',
  'leftElbow',
  'rightElbow',
  'leftKnee',
  'rightKnee',
];
const footNames = ['leftFoot', 'rightFoot'];
const handNames = ['leftBallGrip', 'rightBallGrip'];
const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ordinal = (clip) =>
  Array.from(clip, (char) => digits.indexOf(char)).reduce((value, digit) => value * 62 + digit, 0);
function poseGap(a, b, names) {
  return Math.sqrt(
    names.reduce((sum, name) => {
      const x = a[name].x - a.pelvis.x - (b[name].x - b.pelvis.x);
      const z = a[name].z - a.pelvis.z - (b[name].z - b.pelvis.z);
      return sum + x * x + (a[name].y - b[name].y) ** 2 + z * z;
    }, 0) / names.length,
  );
}
// Consecutive clips from the same source bank may be one original recording.
// Names nominate a join, but body, shoe and grip meshes must still agree.
const bank = Map.groupBy([...byKey.values()], (clip) => clip.entry.library);
for (const clips of bank.values()) {
  clips.sort((a, b) => ordinal(a.entry.clip) - ordinal(b.entry.clip));
  for (let i = 1; i < clips.length; i++) {
    const a = clips[i - 1];
    const b = clips[i];
    const step = ordinal(b.entry.clip) - ordinal(a.entry.clip);
    if (
      step < 1 ||
      step > 2 ||
      a.entry.clip.length !== b.entry.clip.length ||
      next.get(a.entry.key)?.some((link) => link.to === b.entry.key)
    )
      continue;
    addJoin(
      {
        from: a.entry.key,
        to: b.entry.key,
        bodyRmsM: poseGap(a.endPose, b.startPose, bodyNames),
        footRmsM: poseGap(a.endPose, b.startPose, footNames),
        handRmsM: poseGap(a.endPose, b.startPose, handNames),
      },
      true,
    );
  }
}

function isEntry(clip) {
  if (clip.first.sole > planted || clip.entry.constantPose) return false;
  return (
    phases(clip, 'takeoff', 'lift', 'entry', 'preparation') ||
    /into a.*(?:jump|takeoff)/i.test(clip.entry.label) ||
    (!phases(clip, 'airborne', 'landing') && clip.last.root.y - clip.first.root.y > 0.12)
  );
}
function isExit(clip) {
  return (
    phases(clip, 'landing', 'lowering', 'recovery') &&
    Math.abs(clip.last.sole) <= planted &&
    clip.last.headOverRoot >= 0.32 &&
    clip.last.grip.left.point.y < clip.last.headY &&
    clip.last.grip.right.point.y < clip.last.headY
  );
}
function search(key, backwards, admit, limit = 9, used = new Set()) {
  if (!limit || used.has(key)) return [];
  const clip = byKey.get(key);
  if (admit(clip)) return [{ clips: [clip], cost: 0 }];
  const paths = (backwards ? previous : next).get(key) ?? [];
  const seen = new Set([...used, key]);
  return paths
    .flatMap((link) =>
      search(backwards ? link.from : link.to, backwards, admit, limit - 1, seen).map((path) => ({
        clips: backwards ? [...path.clips, clip] : [clip, ...path.clips],
        cost: path.cost + link.cost,
      })),
    )
    .sort((a, b) => a.cost - b.cost || a.clips.length - b.clips.length)
    .slice(0, 3);
}

function contact(clip, hand) {
  const candidates = clip.frames.filter((frame) => {
    const p = frame.grip[hand];
    if (
      hand === 'both' &&
      (frame.separation > 0.24 ||
        Math.abs(frame.grip.left.point.y - frame.grip.right.point.y) > 0.14)
    )
      return false;
    const other = hand === 'right' ? frame.grip.left.point : frame.grip.right.point;
    if (hand !== 'both' && p.point.y - other.y < 0.18) return false;
    return p.point.y >= frame.headY + 0.04 && p.forward >= -0.12;
  });
  return candidates.sort(
    (a, b) =>
      b.grip[hand].point.y +
      b.grip[hand].forward * 0.22 -
      (a.grip[hand].point.y + a.grip[hand].forward * 0.22),
  )[0];
}

const accepted = new Map();
const failures = new Map();
const contextualCandidates = [];
function addCase(clip, cue, authoredWindow) {
  const seed = clip.entry.key;
  const entry = authoredWindow?.entry ?? search(seed, true, isEntry)[0];
  const exit = authoredWindow?.exit ?? search(seed, false, isExit)[0];
  const hand = cue.hand;
  const sample = cue.frame;
  const failure = (reason) => {
    const list = failures.get(seed) ?? new Set();
    list.add(reason);
    failures.set(seed, list);
  };
  if (!entry || !exit || entry.clips.length < 2 || exit.clips.length < 2) {
    failure(
      !entry
        ? 'no close takeoff join'
        : !exit
          ? 'no close landing join'
          : 'no separate entry and recovery',
    );
    return;
  }
  const clips = [...entry.clips, ...exit.clips.slice(1)];
  const style = cue.action.includes('dunk') ? 'dunk' : 'layup';
  const lift =
    style === 'dunk' ? Math.max(0, RIM_HEIGHT + rimClearance - sample.grip[hand].point.y) : 0;
  if (lift > maximumDunkLift) return failure('dunk grip beyond normal rim lift');
  let total = 0;
  let travel = 0;
  let x = 0;
  let z = 0;
  let prepX = 0;
  let prepZ = 0;
  let turn = 0;
  const frames = [];
  for (const [i, part] of clips.entries()) {
    for (const frame of part.frames) frames.push({ ...frame, at: round(total + frame.time) });
    for (let i = 1; i < part.frames.length; i++)
      travel += distance(part.frames[i - 1].root, part.frames[i].root);
    const dx = part.last.root.x - part.first.root.x;
    const dz = part.last.root.z - part.first.root.z;
    x += dx;
    z += dz;
    if (i < entry.clips.length - 1) {
      prepX += dx;
      prepZ += dz;
    }
    turn += angle(part.last.yaw - part.first.yaw);
    total += part.duration;
  }
  const offset = entry.clips.slice(0, -1).reduce((sum, part) => sum + part.duration, 0);
  const releaseAt = round(offset + sample.time);
  const at = frames.findIndex((frame) => frame.at === releaseAt);
  let nativeLeave = at;
  let grounded = at;
  while (nativeLeave > 0 && frames[nativeLeave - 1].sole > planted) nativeLeave--;
  while (grounded + 1 < frames.length && frames[grounded].sole > planted) grounded++;
  const nativeFlight =
    sample.sole > planted && nativeLeave < at && frames[grounded].sole <= planted;
  const leave = nativeFlight ? frames[nativeLeave].at : (authoredWindow?.leave ?? round(offset));
  const land = nativeFlight ? frames[grounded].at : (authoredWindow?.land ?? round(total));
  if (!(leave < releaseAt && releaseAt < land))
    return failure('invalid takeoff/contact/landing order');
  if (releaseAt - leave < 0.08 || land - releaseAt < 0.07 || total > 3.5)
    return failure('contact too near transition or complete sequence too long');
  const first = clips[0];
  const approachM = entry.clips
    .slice(0, -1)
    .reduce((sum, part) => sum + distance(part.first.root, part.last.root), 0);
  if (style === 'layup' && !cue.fit && !hasLayupClue(clip)) {
    const before = frames.filter((frame) => frame.at < leave);
    const gather = before.some(
      (frame) => frame.grip[hand].forward >= 0.09 && frame.grip[hand].point.y <= frame.headY + 0.08,
    );
    if (!gather || approachM < 0.24 || sample.grip[hand].forward < 0.12)
      return failure('no clear forward gather and one-hand finish');
  }
  const approach =
    approachM < 0.24 || (approachM < 0.48 && /crouch|stand|rises/i.test(first.entry.label))
      ? 'standing'
      : 'driving';
  const turnDegrees = degrees(turn);
  const gather = frames.filter((frame) => frame.at <= releaseAt);
  const gatherGripTravelM = round(
    gather.reduce(
      (sum, frame, i, run) =>
        i === 0
          ? sum
          : sum +
            frame.grip[hand].point
              .clone()
              .sub(frame.root)
              .distanceTo(run[i - 1].grip[hand].point.clone().sub(run[i - 1].root)),
      0,
    ),
  );
  const peakTurnDegrees = Math.max(
    ...gather.map((frame) => Math.abs(degrees(angle(frame.yaw - first.first.yaw)))),
  );
  // These tiers describe the performed style. Rim reach is a separate measured constraint.
  const difficulty =
    peakTurnDegrees >= 65 || gatherGripTravelM >= 3.6
      ? 'advanced'
      : peakTurnDegrees >= 28 || gatherGripTravelM >= 2.65
        ? 'athletic'
        : 'basic';
  const id = cue.action + '-' + clip.entry.clip;
  const window = clips.map((part, i) => ({
    clip: part.entry.clip,
    from: round(part.from),
    to: round(part.to),
    kind: i < entry.clips.length - 1 ? 'takeoff' : phases(part, 'landing') ? 'landing' : 'airborne',
  }));
  const joins =
    authoredWindow?.joins ??
    clips
      .slice(1)
      .map((part, i) => next.get(clips[i].entry.key)?.find((link) => link.to === part.entry.key));
  assert(joins.every(Boolean));
  const takeoff =
    frames.findLast((frame) => frame.at < leave && frame.sole <= planted) ?? frames[0];
  const lastPlanted =
    Math.abs(takeoff.leftSole - takeoff.rightSole) < 0.035
      ? 'both'
      : takeoff.leftSole < takeoff.rightSole
        ? 'left'
        : 'right';
  let secure;
  if (cue.action === 'alley-oop-dunk' || cue.action === 'putback') {
    const preferred = releaseAt - 0.15;
    const pocket = frames
      .filter(
        (frame) =>
          frame.at > leave &&
          frame.at < releaseAt - 0.09 &&
          frame.separation <= 0.27 &&
          frame.grip.both.point.y > frame.headY,
      )
      .sort((a, b) => Math.abs(a.at - preferred) - Math.abs(b.at - preferred))[0];
    if (!pocket) return failure('no distinct airborne secure pose before contact');
    secure = pocket.at;
  }
  const measurements = {
    gripHeightM: round(sample.grip[hand].point.y),
    gripSeparationM: round(sample.separation),
    gripForwardM: round(sample.grip[hand].forward),
    liftToRimM: round(lift),
    rootPathM: round(travel),
    rootTravelM: [round(x), round(z)],
    rootTurnsDegrees: turnDegrees,
    peakTurnDegrees,
    approachM: round(approachM),
    approachSpeedMps: round(approachM / Math.max(1 / hz, offset)),
    entryAngleDegrees:
      approachM < 0.1
        ? 0
        : degrees(angle(Math.atan2(prepZ, prepX) - first.first.yaw - Math.PI / 2)),
    gatherGripTravelM,
    takeoffFoot: lastPlanted,
    takeoffSoleM: round(takeoff.sole),
    contactSoleM: round(sample.sole),
    landingSoleM: round(clips.at(-1).last.sole),
    nativeFlight,
    worstBodyJoinM: round(Math.max(...joins.map((join) => join.bodyRmsM))),
    worstFootJoinM: round(Math.max(...joins.map((join) => join.footRmsM))),
    worstHandJoinM: round(Math.max(...joins.map((join) => join.handRmsM))),
    worstVerticalJoinM: round(Math.max(...joins.map((join) => join.verticalM))),
    worstYawJoinDegrees: round(Math.max(...joins.map((join) => join.yawDegrees))),
  };
  const score =
    entry.cost + exit.cost + lift * 0.12 + (nativeFlight ? 0 : 0.08) - (cue.fit ? 1 : 0);
  const value = {
    id,
    ...(authoredWindow && { label: authoredWindow.label }),
    style,
    move:
      cue.action === 'one-hand-dunk'
        ? 'dunk-one-hand'
        : cue.action === 'two-hand-dunk'
          ? 'dunk-two-hand'
          : cue.action === 'alley-oop-dunk'
            ? 'dunk-alley-oop'
            : cue.action,
    hand,
    approach,
    difficulty,
    phases: window,
    cues: { leave, ...(secure === undefined ? {} : { secure }), contact: releaseAt, land },
    measurements,
    source: {
      keys: clips.map((part) => part.entry.key),
      fit: cue.fit ?? null,
      proof: authoredWindow
        ? 'reviewed source windows'
        : cue.fit
          ? 'reviewed grip'
          : 'measured grip candidate',
    },
    score,
  };
  accepted.set(id, value);

  if (cue.action !== 'two-hand-dunk' && cue.action !== 'layup') return;
  const pockets = frames.filter((frame) => {
    const timeToRelease = releaseAt - frame.at;
    const midpoint = frame.grip.both;
    return (
      frame.at > leave &&
      timeToRelease >= 0.09 &&
      timeToRelease <= 0.28 &&
      frame.separation <= 0.27 &&
      midpoint.point.y > frame.headY + 0.025 &&
      midpoint.forward > 0.05 &&
      (frame.sole > planted || frame.root.y > takeoff.root.y + 0.1)
    );
  });
  const pocket = pockets.find((frame, i) => {
    const adjacent = pockets[i + 1];
    return (
      adjacent &&
      adjacent.at > frame.at &&
      adjacent.at - frame.at < 2 / hz &&
      frame.grip.both.point.distanceTo(adjacent.grip.both.point) < 0.13
    );
  });
  if (!pocket) return;
  const dunk = cue.action === 'two-hand-dunk';
  contextualCandidates.push({
    ...value,
    id: (dunk ? 'alley-oop-dunk' : 'putback') + '-' + clip.entry.clip,
    label: undefined,
    move: dunk ? 'dunk-alley-oop' : 'putback',
    cues: { ...value.cues, secure: pocket.at },
    measurements: {
      ...measurements,
      secureGripHeightM: round(pocket.grip.both.point.y),
      secureGripSeparationM: round(pocket.separation),
    },
    source: { ...value.source, proof: 'measured elevated secure and release' },
    score: score + pocket.separation,
  });
}

for (const clip of byKey.values()) {
  const authored = known.get(clip.entry.key) ?? [];
  for (const cue of authored) {
    const frame = clip.frames.find((frame) => Math.abs(frame.time - cue.seconds) < 0.001);
    if (frame && cue.hand) addCase(clip, { ...cue, frame });
  }
  if (clip.entry.constantPose || !phases(clip, 'airborne', 'extension')) continue;
  if (!isDunk(clip) && clip.entry.library !== 'shooting') continue;
  const both = isDunk(clip) && contact(clip, 'both');
  const left = contact(clip, 'left');
  const right = contact(clip, 'right');
  const hand =
    both &&
    both.grip.both.point.y >=
      Math.max(left?.grip.left.point.y ?? 0, right?.grip.right.point.y ?? 0) - 0.08
      ? 'both'
      : (left?.grip.left.point.y ?? 0) > (right?.grip.right.point.y ?? 0)
        ? 'left'
        : 'right';
  const frame = { both, left, right }[hand];
  if (!frame) continue;
  const action = isDunk(clip) ? (hand === 'both' ? 'two-hand-dunk' : 'one-hand-dunk') : 'layup';
  if (authored.some((cue) => cue.action === action)) continue;
  addCase(clip, { action, hand, frame });
}

// These recordings continue at an interior keyframe in the following source.
// Times use native 60 Hz sample indices, including the release at a seam.
const reviewedWindows = [
  {
    action: 'reverse-layup',
    label: 'High Reach Reverse',
    hand: 'right',
    contact: ['1eZxCn', 11],
    leave: 12,
    land: 52,
    windows: [
      ['3cX2k6', 12],
      ['3cX2k7', 10],
      ['1eZxCn', 12],
      ['4PK9Se', 12],
      ['4PK9Sf', 15],
    ],
  },
  {
    action: 'layup',
    label: 'Long-Stride High Scoop',
    hand: 'right',
    contact: ['2d941w', 10],
    leave: 26,
    land: 39,
    windows: [
      ['4TAsLK', 20],
      ['2d941v', 4],
      ['2d941w', 10],
      ['4TC5I0', 20],
      ['4TC5I1', 15],
    ],
  },
  {
    action: 'layup',
    label: 'Compact Knee Drive',
    hand: 'right',
    contact: ['49f5kd', 6],
    leave: 26,
    land: 40,
    windows: [
      ['445uvb', 18],
      ['49f5kc', 8],
      ['49f5kd', 6],
      ['4477sH', 8],
      ['4477sI', 36],
    ],
  },
  {
    action: 'layup',
    label: 'Two-Step Outside-Hand Layup',
    hand: 'right',
    contact: ['4OFDiL', 10],
    leave: 45,
    land: 63,
    windows: [
      ['2PQRnF', 36],
      ['4OFDiK', 9],
      ['4OFDiL', 10],
      ['2PRejv', 8],
      ['2PRejw', 15],
    ],
  },
  {
    action: 'finger-roll',
    label: 'High Finger Roll',
    hand: 'right',
    contact: ['1StKSI', 6],
    leave: 12,
    land: 50,
    windows: [
      ['3cWHzb', 12],
      ['3cWHzc', 7],
      ['1StKSI', 9, 2],
      ['3Fg1PD', 19],
      ['3Fg1PE', 16],
    ],
  },
  {
    action: 'layup',
    label: 'Standing Scoop Layup',
    hand: 'right',
    contact: ['2So48x', 13],
    leave: 12,
    land: 45,
    windows: [
      ['3FpYQR', 9],
      ['2So48w', 3],
      ['2So48x', 13],
      ['3FqlN7', 14],
      ['3FqlN8', 21],
    ],
  },
];

function measureReviewedWindow(review) {
  const [contactClip, contactFrame] = review.contact;
  const contactSeconds = contactFrame / hz;
  const clips = review.windows.map(([clip, end, start = 0]) => {
    const source = byKey.get('basketball/shooting/player/' + clip);
    assert(source, clip + ' is missing from the sampled shooting library');
    const glb = readGlb(new URL(source.entry.file, assets));
    const animation = glb.doc.animations.find((animation) => animation.name === clip);
    return measure(source.entry, glb, animation, {
      from: start / hz,
      to: end / hz,
      ...(clip === contactClip && { contact: contactSeconds }),
    });
  });
  const contactIndex = clips.findIndex((part) => part.entry.clip === contactClip);
  const clip = clips[contactIndex];
  const frame = clip?.frames.find(
    (frame) => Math.abs(clip.from + frame.time - contactSeconds) < 0.0001,
  );
  const grip = frame?.grip[review.hand];
  const guide = frame?.grip[review.hand === 'left' ? 'right' : 'left'];
  assert(
    grip && grip.point.y >= frame.headY + 0.04 && grip.forward > -0.12,
    review.label + ' release grip',
  );
  // An underhand release uncurls the wrist in front of the body even if the guide remains high.
  const beforeRoll = clip.frames.find(
    (frame) => Math.abs(clip.from + frame.time - contactSeconds + 4 / hz) < 0.0001,
  )?.wristRoll[review.hand];
  const roll = frame.wristRoll[review.hand];
  const distinctRoll =
    review.action === 'finger-roll' &&
    beforeRoll &&
    roll.forearmY > 0.85 &&
    roll.forward - beforeRoll.forward > 0.22 &&
    frame.separation > 0.235;
  assert(
    grip.point.y - guide.point.y >= 0.14 || distinctRoll,
    `${review.label} releasing hand (${round(frame.separation)}m grip separation, ${round(roll.forward)} forward roll)`,
  );
  assert(
    Math.abs(clips[0].first.sole) <= planted && isExit(clips.at(-1)),
    review.label + ' ground endpoints',
  );
  const joins = clips.slice(1).map((part, i) => {
    const prev = clips[i];
    const bodyRmsM = poseGap(prev.endPose, part.startPose, bodyNames);
    const footRmsM = poseGap(prev.endPose, part.startPose, footNames);
    const handRmsM = poseGap(prev.endPose, part.startPose, handNames);
    const yaw = Math.abs(angle(prev.last.yaw - part.first.yaw));
    const verticalM = Math.abs(prev.last.root.y - part.first.root.y);
    assert(
      bodyRmsM <= bodyJoinLimit &&
        Math.max(footRmsM, handRmsM) <= handFootJoinLimit &&
        yaw <= yawJoinLimit &&
        verticalM <= verticalJoinLimit,
      review.label + ' ' + prev.entry.clip + ' into ' + part.entry.clip,
    );
    return { bodyRmsM, footRmsM, handRmsM, verticalM, yawDegrees: degrees(yaw) };
  });
  addCase(
    clip,
    { action: review.action, hand: review.hand, frame, fit: contactClip },
    {
      label: review.label,
      entry: { clips: clips.slice(0, contactIndex + 1), cost: 0 },
      exit: { clips: clips.slice(contactIndex), cost: 0 },
      leave: round(review.leave / hz),
      land: round(review.land / hz),
      joins,
    },
  );
  assert(
    accepted.has(review.action + '-' + contactClip),
    review.label + ' failed the full finish checks',
  );
}
for (const review of reviewedWindows) measureReviewedWindow(review);

const contexts = Map.groupBy(
  contextualCandidates,
  (variant) => `${variant.move}/${variant.approach}`,
);
for (const candidates of contexts.values()) {
  candidates.sort((a, b) => a.score - b.score || a.id.localeCompare(b.id));
  for (const variant of candidates.filter((variant) => !accepted.has(variant.id)).slice(0, 2)) {
    accepted.set(variant.id, variant);
  }
}

const chains = new Map();
for (const value of [...accepted.values()].sort(
  (a, b) => a.score - b.score || a.id.localeCompare(b.id),
)) {
  const groups = value.source.keys.map((key) => byKey.get(key).entry.exactGroup);
  const signature = value.move + ':' + groups.join('/');
  if (!chains.has(signature)) chains.set(signature, value);
}
const variants = [...chains.values()];
const labels = {
  'dunk-one-hand': 'One-Hand Dunk',
  'dunk-two-hand': 'Two-Hand Dunk',
  'dunk-alley-oop': 'Alley-Oop Dunk',
  layup: 'Layup',
  'reverse-layup': 'Reverse Layup',
  'finger-roll': 'Finger Roll',
  putback: 'Putback',
};
const counted = new Map();
const runtime = variants.map(({ source, score, ...value }) => {
  const prefix = value.approach === 'standing' ? 'Standing' : 'Driving';
  const hand = value.hand === 'left' ? ' Left' : value.hand === 'right' ? ' Right' : '';
  const name =
    value.label ??
    (value.move === 'putback' || value.move === 'dunk-alley-oop'
      ? labels[value.move]
      : prefix + hand + ' ' + labels[value.move]);
  const index = (counted.get(name) ?? 0) + 1;
  counted.set(name, index);
  return { ...value, label: index === 1 ? name : `${name} ${index}` };
});
const used = new Set(variants.flatMap((variant) => variant.source.keys));
const inputs = [...byKey.values()].map((clip) => ({
  key: clip.entry.key,
  file: clip.entry.file,
  label: clip.entry.label,
  state: used.has(clip.entry.key)
    ? 'assembled'
    : failures.has(clip.entry.key)
      ? 'incomplete-fit'
      : 'component',
  seconds: round(clip.duration),
  rootTravelM: round(distance(clip.first.root, clip.last.root)),
  soleStartM: round(clip.first.sole),
  soleEndM: round(clip.last.sole),
  ...(failures.has(clip.entry.key) ? { incompleteFits: [...failures.get(clip.entry.key)] } : {}),
}));
const counts = (items, key) =>
  Object.fromEntries([...Map.groupBy(items, key)].map(([key, list]) => [key, list.length]));
const summary = {
  sampled: byKey.size,
  sourceBanks: counts([...byKey.values()], (clip) => clip.entry.library),
  closeJoins: [...next.values()].flat().length,
  contactCandidates: accepted.size,
  distinctAssemblies: variants.length,
  byMoveAndApproach: counts(
    runtime,
    (variant) => variant.move + '/' + variant.approach + '/' + variant.hand,
  ),
};
const report = {
  method:
    'High-detail native player model sampled at 60 Hz. Independent assemblies omit exact-motion duplicates. Grip and sole geometry is measured from the source; live rim placement, ownership and trajectories come from the worker. A close-pose join is not itself a rim fit.',
  constraints: {
    sampleHz: hz,
    plantedSoleM: planted,
    maximumDunkLiftM: maximumDunkLift,
    closeJoinBodyM: bodyJoinLimit,
    closeJoinFootAndHandM: handFootJoinLimit,
    closeNativeJoinBodyM: nativeBodyJoinLimit,
    closeNativeJoinFootAndHandM: nativeHandFootJoinLimit,
    maxJoinYawDegrees: degrees(yawJoinLimit),
    maxJoinVerticalM: verticalJoinLimit,
  },
  summary,
  variants: variants.map(({ score, ...variant }) => variant),
  sourceClips: inputs,
};
const pretty = (object) => JSON.stringify(object, null, 2);
const tight = (array) =>
  '[\n' + array.map((entry) => '  ' + JSON.stringify(entry)).join(',\n') + '\n]';
const outputs = [
  [
    new URL('../lib/dynasty/live/basketball-rim-finishes.mjs', import.meta.url),
    '// Generated by scripts/build-basketball-rim-finishes.mjs.\nexport const rimFinishes = ' +
      tight(runtime) +
      ';\n',
  ],
  [
    new URL('basketball-finish-candidates.json', docs),
    pretty({ ...report, variants: undefined, sourceClips: undefined }).slice(0, -2) +
      ',\n  "variants": ' +
      tight(report.variants) +
      ',\n  "sourceClips": ' +
      tight(report.sourceClips) +
      '\n}\n',
  ],
];
if (process.argv.includes('--write')) {
  for (const [file, content] of outputs) writeFileSync(file, content);
} else {
  for (const [file, content] of outputs)
    assert.equal(
      readFileSync(file, 'utf8'),
      content,
      file.pathname + ' is stale. Run with --write.',
    );
}
console.log(pretty(summary));
