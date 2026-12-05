#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { naturalActionsFor, naturalProfile } from './natural-motion-profile.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const folder = 'docs/gameplay-motion-library';
const sports = ['basketball', 'football'];
const read = (file) => JSON.parse(fs.readFileSync(path.join(repo, file), 'utf8'));
const round = (value) => (Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null);

const basketballBanks = {
  bench: 'sideline',
  celebrations: 'celebration',
  coaches: 'gesture',
  collisions: 'contact-reaction',
  cutting: 'direction-change',
  dunking: 'rim-finish',
  'dunking-alternate': 'rim-finish',
  jumping: 'jump',
  locomotion: 'locomotion',
  passing: 'passing-and-receiving',
  shooting: 'shooting',
  steals: 'defensive-reach',
  turning: 'direction-change',
};

const physicalFamilies = [
  [
    'ground-recovery',
    /\b(?:get(?:s|ting)? up|ris(?:e|es|ing) from (?:the )?(?:ground|floor|prone|seated|kneel(?:ing)?))\b/i,
  ],
  ['fall', /\b(?:fall(?:s|ing)?|tumble|dives? to (?:the )?ground)\b/i],
  ['ground-motion', /\b(?:roll(?:s|ing)? (?:on|onto|backward)|lying|prone)\b/i],
  [
    'direction-change',
    /\b(?:turn(?:s|ing)?|directional change|change of direction|cut(?:s|ting)?)\b/i,
  ],
  ['jump', /\b(?:jump(?:s|ing)?|airborne|land(?:s|ing)?|takeoff)\b/i],
  [
    'locomotion',
    /\b(?:walk(?:s|ing)?|run(?:s|ning)?|jog(?:s|ging)?|sprint(?:s|ing)?|steps?|stepping|stride)\b/i,
  ],
  ['reach', /\b(?:reach(?:es|ing)?|extend(?:s|ing|ed) arms?)\b/i],
  ['stance', /\b(?:stance|idle|standing pose|standing .*weight shift|kneeling pose)\b/i],
];

const footballFamilies = {
  idle: 'stance',
  pose: 'stance',
  reach: 'reach',
  fall: 'fall',
  ground: 'ground-motion',
  'ground-recovery': 'ground-recovery',
  recovery: 'ground-recovery',
  transition: 'transition',
  jump: 'jump',
  gesture: 'gesture',
  'upper-body': 'upper-body',
};

function classify(clip, sport, reviewedRoles) {
  const { name, category } = clip.description;
  if (clip.constantSkeletalTracks && /\b(?:rest pose|reference pose)\b/i.test(name)) {
    return ['reference-pose', 'description'];
  }
  if (clip.role === 'hands') return ['hand-layer', 'rig-role'];

  const review = reviewedRoles[0]?.split('.')[0];
  if (review) {
    const family = {
      dribble: 'dribbling',
      gather: 'passing-and-receiving',
      pass: 'passing-and-receiving',
      shot: 'shooting',
    }[review];
    if (family) return [family, 'visual-review'];
  }
  const physical = physicalFamilies.find(([, pattern]) => pattern.test(name))?.[0];
  if (sport === 'basketball') {
    const bank = basketballBanks[clip.library];
    if (bank) return [bank, 'bank-context'];
  }
  if (sport === 'football' && footballFamilies[category]) {
    return [footballFamilies[category], 'description'];
  }
  if (physical) return [physical, 'description'];
  if (/standing|weight shift/i.test(name)) return ['stance', 'description'];
  if (/rises?|crouch|bend(?:s|ing)?/i.test(name)) return ['transition', 'description'];
  if (/arms?|hands?|head/i.test(name)) return ['upper-body', 'description'];
  return ['general-motion', 'description'];
}

const phasePatterns = [
  [
    'entry',
    /\b(?:into (?:a |an )?(?:stance|crouch|run)|(?:rise|rises|rising) from (?:a |the )?crouch|settles? into)\b/i,
  ],
  ['takeoff', /\b(?:takeoff|into (?:a )?jump|jump(?:s|ing)? (?:with|and|from))\b/i],
  ['airborne', /\bairborne\b/i],
  [
    'lift',
    /\b(?:ris(?:e|es|ing)|rais(?:e|es|ing)) (?:with )?(?:raised )?(?:hands|arms) (?:near|towards?) (?:the )?(?:face|head)\b/i,
  ],
  ['extension', /\b(?:extend(?:s|ing|ed)?|extension|reach(?:es|ing)?)\b/i],
  [
    'lowering',
    /\b(?:lower(?:s|ing|ed)? (?:a |one |both |raised |extended |his )*(?:arms?|hands?)|arms? (?:lower|lowering))\b/i,
  ],
  ['landing', /\bland(?:s|ing)?\b/i],
  ['fall', /\b(?:fall(?:s|ing)?|tumble|dives? to (?:the )?ground)\b/i],
  [
    'recovery',
    /\b(?:get(?:s|ting)? up|ris(?:e|es|ing) from (?:the )?(?:ground|floor|prone|seated|kneel(?:ing)?)|and rise|return(?:s|ing)? to standing)\b/i,
  ],
  ['stance', /\b(?:stance|idle|standing pose)\b/i],
];

function phasesAndTags(clip, review) {
  const { name, tags: labelTags } = clip.description;
  const phases = new Set(phasePatterns.filter(([, re]) => re.test(name)).map(([phase]) => phase));
  for (const role of review?.roles ?? []) {
    const phase = {
      'gather.two-hand': 'gather',
      'receive.two-hand': 'receive',
      'return-to-ready': 'recovery',
      'pass.push.two-hand': 'release',
      'shot.preparation': 'preparation',
      'shot.lift': 'lift',
      'shot.extension.right': 'extension',
      'shot.follow-through': 'follow-through',
      'shot.landing-and-recovery': 'landing',
      'shot.stationary-setup': 'preparation',
      'shot.stationary-lift-and-extension': 'extension',
      'shot.stationary-recovery': 'recovery',
      'dribble.jog.right': 'cycle',
    }[role];
    if (phase) phases.add(phase);
  }
  if (clip.constantSkeletalTracks) phases.add('pose');
  if (clip.loop === true) phases.add('cycle');

  const tags = new Set(labelTags ?? []);
  for (const [tag, re] of [
    ['walking', /\bwalk(?:s|ing)?\b/i],
    ['running', /\brun(?:s|ning)?\b/i],
    ['stepping', /\b(?:steps?|stepping)\b/i],
    ['crouched', /\b(?:crouch\w*|bent stance|low stance|bent-over)\b/i],
    ['hand-down', /\bhand-down\b/i],
    ['kneeling', /\b(?:kneel\w*|drop to (?:a )?knee)\b/i],
    ['overhead-reach', /\b(?:overhead|above head)\b/i],
    ['low-reach', /\b(?:low reach|reach(?:es|ing)? (?:down|downward))\b/i],
    [
      'fall-forward',
      /\b(?:fall\w* forward|fall\w* .*onto (?:the )?front|forward fall|forward tumble)\b/i,
    ],
    ['fall-backward', /\b(?:fall\w* backward|fall\w* .*onto (?:the )?back|backward fall)\b/i],
    ['roll', /\broll(?:s|ing)?\b/i],
    ['dive', /\bdive(?:s)?\b/i],
  ]) {
    if (re.test(name)) tags.add(tag);
  }
  return { phases: [...phases].sort(), descriptionTags: [...tags].sort() };
}

function measurements(clip) {
  const m = clip.measurements;
  const travel = m.horizontalTravel;
  // The inventory's right-and-up frame points its third axis toward the back.
  const [right, , back] = travel.netInInitialBodyFrameM;
  const forward = -back;
  const reliableHeading = m.heading.initialReliable && m.heading.reliableSampleFraction >= 0.8;
  const direction = !reliableHeading
    ? null
    : Math.hypot(right, forward) < 0.15
      ? 'limited-net-travel'
      : Math.abs(right) >= 1.5 * Math.abs(forward)
        ? right > 0
          ? 'right'
          : 'left'
        : Math.abs(forward) >= 1.5 * Math.abs(right)
          ? forward > 0
            ? 'forward'
            : 'backward'
          : `${forward > 0 ? 'forward' : 'backward'}-${right > 0 ? 'right' : 'left'}`;
  return {
    direction,
    pathM: round(travel.pathLengthM),
    meanSpeedMps: round(travel.meanSpeedMps),
    headingChangeDeg: reliableHeading ? round(m.heading.changeDegrees) : null,
    pelvisHeightRangeM: m.pelvisHeightM && round(m.pelvisHeightM.max - m.pelvisHeightM.min),
    handAboveHeadFraction: {
      left: round(m.hands.left?.aboveHeadSampleFraction),
      right: round(m.hands.right?.aboveHeadSampleFraction),
    },
    endpointRmsM: round(m.endpointPose.rmsDifferenceM),
  };
}

function actionEvidence(sport) {
  const byKey = new Map();
  for (const action of read(`docs/action-coverage/${sport}.json`).actions) {
    for (const match of [...action.candidatePool, ...action.componentPool]) {
      if (!byKey.has(match.key)) byKey.set(match.key, []);
      byKey.get(match.key).push([action.id, match.tier]);
    }
  }
  return byKey;
}

const basketballCueLabels = {
  'event.TAG_RIGHTHAND': 'right-hand',
  'event.TAG_LEFTHAND': 'left-hand',
  'event.EVENT_BALL_BOUNCE': 'ball-bounce',
  'csisEvent.Sfx_Dribble': 'dribble',
  'csisEvent.Sfx_DribbleBig': 'dribble',
  'csisEvent.Sfx_Catch': 'catch',
  'csisEvent.Sfx_Block': 'block',
  'csisEvent.Sfx_SlamDunk': 'dunk',
  'csisEvent.Sfx_RimRelease': 'rim-release',
  'csisEvent.Sfx_HumanImpact_Collision': 'collision',
  'csisEvent.Sfx_HumanImpact_Fall': 'fall',
};

const reviewedActionRoles = {
  basketball: {
    'pass.general': ['pass'],
    'pass.bounce': ['pass.bounce'],
    'pass.chest': ['pass.push'],
    'pass.overhead': ['pass.overhead-extension-recovery'],
    'receive.general': ['receive'],
    'shot.general': ['shot'],
    'shot.airborne': ['shot.airborne-extension', 'shot.airborne-follow-through'],
    'shot.set': [
      'shot.stationary-setup',
      'shot.stationary-lift',
      'shot.stationary-lift-and-extension',
      'shot.stationary-recovery',
    ],
    'dribble.crossover': ['dribble.crossover-footwork', 'dribble.crossover-candidate'],
    'defense.boxout': ['box-out'],
    'defense.block': ['block'],
    'defense.screen': ['screen'],
    'finish.dunk': ['rim-finish'],
    'rebound.general': ['rebound'],
    'reaction.contact': ['contact'],
  },
  football: {
    'snap.general': ['snap'],
    'snap.long': ['snap.long-compatible'],
    'handoff.general': ['handoff'],
    'throw.general': ['throw'],
    'receive.general': ['receive'],
    'block.engage': ['block'],
    'block.release': ['block.break-contact', 'block.shed'],
    'block.drive': ['block.drive'],
    'tackle.general': ['tackle'],
    'ball.loose-recovery': ['loose-ball'],
    'kick.general': ['kick'],
    'punt.general': ['kick.drop-style'],
  },
};

const hasRole = (roles, prefix) =>
  roles.some((role) => role === prefix || role.startsWith(`${prefix}.`));

function usageFor(clip, family, phases, roles, candidates) {
  const observed = [...new Set(roles)];
  if (family === 'reference-pose') return { basis: 'reference', roles: ['reference-pose'] };
  if (clip.role !== 'player') {
    return { basis: 'rig-role', roles: [`${clip.role}.${family}`] };
  }
  if (observed.length) return { basis: 'visual-review', roles: observed };
  if (clip.constantSkeletalTracks) return { basis: 'description', roles: [`${family}.pose`] };
  if (candidates.length) {
    return {
      basis: 'candidate-screen',
      roles: [...new Set(candidates.map(([action]) => action))],
    };
  }
  return {
    basis: 'description',
    roles: phases.length ? phases.map((phase) => `${family}.${phase}`) : [family],
  };
}

function fitEvidence(sport) {
  const fitted = {};
  const register = (action, trial, file, clips) => {
    const { id, description, role, target, adapted, measured } = trial;
    (fitted[action] ??= []).push({
      id,
      file,
      clips,
      action,
      description,
      role,
      target,
      adapted,
      measured,
    });
  };
  const ballFile = 'ball-flight-review.json';
  for (const trial of read(`${folder}/${ballFile}`).cases) {
    if (trial.id.startsWith('long-snap-') && sport === 'football') {
      register(
        'exchange.long-snap',
        trial,
        ballFile,
        trial.participants.map((p) => p.key),
      );
    }
    if (trial.id === 'moving-two-hand-bounce-pass' && sport === 'basketball') {
      register('pass.bounce', trial, ballFile, [trial.participants[0].key, trial.recoveryKeys[0]]);
      register('receive.low', trial, ballFile, [trial.participants[1].key, trial.recoveryKeys[1]]);
    }
  }
  if (sport === 'football') {
    const pairFile = 'football-fit-review.json';
    for (const trial of read(`${folder}/${pairFile}`).trials) {
      const action = {
        'crossing-handoff': 'exchange.crossing-handoff',
        'crossing-handoff-alt': 'exchange.crossing-handoff',
        'short-block-and-shed': 'block.release-shed',
        'short-block-and-shed-alt': 'block.release-shed',
        'sustained-drive': 'block.drive',
        'upright-runner-with-low-dive': 'tackle.miss-or-escape',
      }[trial.id];
      if (action)
        register(
          action,
          trial,
          pairFile,
          trial.participants.map((p) => p.key),
        );
    }
  }
  for (const type of ['natural-fit', 'staff-fit', 'measured-fit']) {
    const file = `${sport}-${type}-review.json`;
    if (!fs.existsSync(path.join(repo, folder, file))) continue;
    for (const trial of read(`${folder}/${file}`).trials) {
      register(trial.action, trial, file, trial.clips);
    }
  }
  return fitted;
}

function build(sport) {
  const { clips, exactMotionGroups } = read(`docs/animation-inventory/${sport}.json`);
  const evidence = actionEvidence(sport);
  const reviews = new Map(
    sport === 'basketball'
      ? read('docs/basketball-visual-review/clip-review.json').selected.map((entry) => [
          entry.key,
          entry,
        ])
      : [],
  );
  const poseReviews = {
    ...(sport === 'basketball' ? read(`${folder}/basketball-pass-review.json`).clips : {}),
    ...read(`${folder}/${sport}-action-review.json`).clips,
  };
  const { clues } = read(`${folder}/${sport}-role-clues.json`);
  const contactLeads = new Map();
  if (sport === 'football') {
    const { pairLeads } = read(`${folder}/football-contact-pair-leads.json`);
    for (const pair of pairLeads) {
      const [first, second] = pair.clips;
      for (const [key, partner] of [
        [first, second],
        [second, first],
      ]) {
        if (!contactLeads.has(key)) contactLeads.set(key, []);
        contactLeads.get(key).push(partner);
      }
    }
  }
  const entries = clips
    .map((clip) => {
      const review = reviews.get(clip.key);
      const poseReview = poseReviews[clip.key];
      const roles = [...(poseReview?.possibleUses ?? []), ...(review?.roles ?? [])];
      const [family, familyBasis] = classify(clip, sport, roles);
      const { phases, descriptionTags } = phasesAndTags(clip, { roles });
      const candidates = [...(evidence.get(clip.key) ?? [])];
      for (const [action, prefixes] of Object.entries(reviewedActionRoles[sport])) {
        if (prefixes.some((prefix) => hasRole(roles, prefix))) {
          candidates.push([action, 'observed-role']);
        }
      }
      const representative = clip.exactMotion.representative;
      const physicalClues = clues[representative];
      const possiblePartners = contactLeads.get(clip.key);
      const cues =
        sport === 'basketball'
          ? [
              ...new Set(
                clip.events.map((event) => basketballCueLabels[event.name]).filter(Boolean),
              ),
            ]
          : [];
      return {
        key: clip.key,
        label: clip.description.name,
        labelConfidence: clip.description.confidence,
        role: clip.role,
        rig: clip.compatibility,
        family,
        familyBasis,
        phases,
        descriptionTags,
        library: clip.library,
        file: clip.file,
        clip: clip.clip,
        seconds: clip.durationSeconds,
        declaredLoop: clip.loop,
        constantPose: clip.constantSkeletalTracks,
        measured: measurements(clip),
        naturalProfile: naturalProfile(clip),
        actionCandidates: candidates,
        usage: usageFor(clip, family, phases, roles, candidates),
        exactGroup: clip.exactMotion.group,
        ...(representative !== clip.key ? { representative } : {}),
        ...(physicalClues ? { physicalClues } : {}),
        ...(possiblePartners ? { possiblePartners } : {}),
        ...(cues.length ? { cues } : {}),
        ...(review ? { reviewedRoles: review.roles } : {}),
        ...(poseReview ? { poseReview } : {}),
      };
    })
    .sort(
      (a, b) =>
        a.role.localeCompare(b.role, 'en') ||
        a.family.localeCompare(b.family, 'en') ||
        a.key.localeCompare(b.key, 'en'),
    );
  const groupIds = new Set(exactMotionGroups.map((group) => group.id));
  const keys = new Set();
  const familiesByRole = {};
  const usageByBasis = {};
  for (const entry of entries) {
    if (keys.has(entry.key) || !groupIds.has(entry.exactGroup)) throw new Error(entry.key);
    keys.add(entry.key);
    const counts = (familiesByRole[entry.role] ??= {});
    counts[entry.family] = (counts[entry.family] ?? 0) + 1;
    const basis = entry.usage.basis;
    usageByBasis[basis] = (usageByBasis[basis] ?? 0) + 1;
  }
  for (const key of new Set([
    ...reviews.keys(),
    ...evidence.keys(),
    ...Object.keys(poseReviews),
    ...Object.keys(clues),
    ...contactLeads.keys(),
  ])) {
    if (!keys.has(key)) throw new Error(`Unknown evidence key: ${key}`);
  }
  const naturalActions = naturalActionsFor(sport, entries, fitEvidence(sport));
  const byKey = new Map(
    entries.map((entry) => {
      const { posture } = entry.naturalProfile.entry ?? {};
      entry.naturalActions = {
        group: `${entry.role}.${entry.family}`,
        variant: [
          entry.naturalProfile.form,
          entry.naturalProfile.pace,
          entry.naturalProfile.direction,
          posture,
        ]
          .filter(Boolean)
          .join('.'),
        candidates: [],
        components: [],
      };
      return [entry.key, entry];
    }),
  );
  for (const action of naturalActions) {
    for (const key of action.candidateKeys)
      byKey.get(key).naturalActions.candidates.push(action.id);
    for (const key of action.componentKeys)
      byKey.get(key).naturalActions.components.push(action.id);
  }
  const naturalFile = path.join(repo, folder, `${sport}-natural-actions.json`);
  const grouped = Map.groupBy(entries, (entry) => entry.naturalActions.group);
  const motionGroups = Object.fromEntries(
    [...grouped].map(([group, members]) => [
      group,
      {
        exports: members.length,
        variants: Object.fromEntries(
          [...Map.groupBy(members, (entry) => entry.naturalActions.variant)].map(
            ([variant, group]) => [variant, group.length],
          ),
        ),
      },
    ]),
  );
  fs.writeFileSync(
    naturalFile,
    `${JSON.stringify({ sport, motionGroups, actions: naturalActions }, null, 2)}\n`,
  );
  console.log(sport, `${naturalActions.length} natural action definitions`);
  const doc = {
    sport,
    summary: { entries: entries.length, exactGroups: groupIds.size, familiesByRole, usageByBasis },
    entries,
  };
  fs.writeFileSync(path.join(repo, folder, `${sport}.json`), `${JSON.stringify(doc, null, 2)}\n`);
  console.log(sport, JSON.stringify(doc.summary));
  buildPhaseLinks(sport, clips);
}

const feet = ['leftFoot', 'rightFoot'];
const hands = ['leftHand', 'rightHand'];
const body = [
  'pelvis',
  'head',
  'leftShoulder',
  'rightShoulder',
  'leftElbow',
  'rightElbow',
  'leftKnee',
  'rightKnee',
  ...feet,
  ...hands,
];

function poseDistance(a, b, landmarks) {
  let squaredDistance = 0;
  for (const name of landmarks) {
    const left = a[name];
    const right = b[name];
    if (!left?.every(Number.isFinite) || !right?.every(Number.isFinite)) return null;
    squaredDistance += left.reduce((total, value, axis) => total + (value - right[axis]) ** 2, 0);
  }
  return Math.sqrt(squaredDistance / landmarks.length);
}

function stableHeading({ heading }) {
  return heading.initialReliable && heading.reliableSampleFraction >= 0.8;
}

function buildPhaseLinks(sport, clips) {
  const bodyLimitM = 0.01;
  const extremityLimitM = 0.015;
  const headLimitSquared = body.length * bodyLimitM ** 2;
  const movingPlayers = clips.filter(
    (clip) =>
      clip.role === 'player' &&
      clip.key === clip.exactMotion.representative &&
      !clip.constantSkeletalTracks &&
      stableHeading(clip.measurements),
  );
  const links = [];
  for (const from of movingPlayers) {
    const end = from.measurements.endpointPose.end;
    if (!end.head) continue;
    for (const to of movingPlayers) {
      if (from === to || from.compatibility !== to.compatibility) continue;
      const start = to.measurements.endpointPose.start;
      if (!start.head) continue;
      const [dx, dy, dz] = end.head.map((axis, i) => axis - start.head[i]);
      if (dx * dx + dy * dy + dz * dz > headLimitSquared) continue;
      const bodyRmsM = poseDistance(end, start, body);
      if (bodyRmsM === null || bodyRmsM > bodyLimitM) continue;
      const footRmsM = poseDistance(end, start, feet);
      const handRmsM = poseDistance(end, start, hands);
      if (footRmsM === null || handRmsM === null || Math.max(handRmsM, footRmsM) > extremityLimitM)
        continue;
      links.push({ from: from.key, to: to.key, bodyRmsM, footRmsM, handRmsM });
    }
  }
  const file = path.join(repo, folder, `${sport}-phase-links.json`);
  fs.writeFileSync(
    file,
    `${JSON.stringify({ sport, bodyLimitM, extremityLimitM, links }, null, 2)}\n`,
  );
  console.log(sport, `${links.length} close phase links`);
}

function rankJoins(sport, matches, referenceKey, before) {
  const { clips } = read(`docs/animation-inventory/${sport}.json`);
  const byKey = new Map(clips.map((clip) => [clip.key, clip]));
  const reference = byKey.get(referenceKey);
  if (!reference) throw new Error(`Unknown clip: ${referenceKey}`);
  if (!stableHeading(reference.measurements)) {
    throw new Error(`Insufficient heading evidence for ${referenceKey}`);
  }
  const ranked = [];
  for (const entry of matches) {
    const clip = byKey.get(entry.key);
    const { endpointPose } = clip.measurements;
    if (
      clip.compatibility !== reference.compatibility ||
      clip.exactMotion.group === reference.exactMotion.group ||
      clip.constantSkeletalTracks ||
      !stableHeading(clip.measurements)
    )
      continue;
    const from = before ? endpointPose.end : reference.measurements.endpointPose.end;
    const to = before ? reference.measurements.endpointPose.start : endpointPose.start;
    const bodyRmsM = poseDistance(from, to, body);
    const footRmsM = poseDistance(from, to, feet);
    const handRmsM = poseDistance(from, to, hands);
    if (bodyRmsM === null || footRmsM === null || handRmsM === null) continue;
    ranked.push({
      ...entry,
      join: {
        from: before ? entry.key : referenceKey,
        to: before ? referenceKey : entry.key,
        bodyRmsM,
        footRmsM,
        handRmsM,
      },
      score: bodyRmsM + 0.5 * (footRmsM + handRmsM),
    });
  }
  ranked.sort((a, b) => a.score - b.score || a.key.localeCompare(b.key, 'en'));
  return ranked.map(({ score: _score, ...entry }) => entry);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    build: { type: 'boolean' },
    family: { type: 'string' },
    phase: { type: 'string' },
    tag: { type: 'string' },
    direction: { type: 'string' },
    action: { type: 'string' },
    natural: { type: 'string' },
    group: { type: 'string' },
    variant: { type: 'string' },
    pace: { type: 'string' },
    posture: { type: 'string' },
    evidence: { type: 'string' },
    role: { type: 'string' },
    'min-speed': { type: 'string' },
    reviewed: { type: 'boolean' },
    use: { type: 'string' },
    clue: { type: 'string' },
    cue: { type: 'string' },
    'with-partner': { type: 'boolean' },
    timing: { type: 'boolean' },
    'joins-from': { type: 'string' },
    'joins-into': { type: 'string' },
    unique: { type: 'boolean' },
    limit: { type: 'string', default: '20' },
  },
});

if (values.build) {
  fs.mkdirSync(path.join(repo, folder), { recursive: true });
  for (const sport of sports) build(sport);
} else {
  const [sport] = positionals;
  if (positionals.length !== 1 || !sports.includes(sport)) {
    throw new Error(
      'Usage: node scripts/gameplay-motion-library.mjs <basketball|football> [filters]',
    );
  }
  const limit = Number(values.limit);
  const minSpeed = values['min-speed'] == null ? null : Number(values['min-speed']);
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    (minSpeed !== null && (!Number.isFinite(minSpeed) || minSpeed < 0))
  ) {
    throw new Error('Use a positive integer limit and a nonnegative minimum speed.');
  }
  const { entries } = read(`${folder}/${sport}.json`);
  const naturalAction = values.natural
    ? read(`${folder}/${sport}-natural-actions.json`).actions.find((a) => a.id === values.natural)
    : null;
  if (values.natural && !naturalAction)
    throw new Error(`Unknown natural action: ${values.natural}`);
  const role = values.role ?? naturalAction?.role ?? 'player';
  const naturalKeys = new Set(
    naturalAction ? [...naturalAction.candidateKeys, ...naturalAction.componentKeys] : [],
  );
  const joinFrom = values['joins-from'];
  const joinInto = values['joins-into'];
  if (joinFrom && joinInto) throw new Error('Choose one join direction.');
  let matches = entries.filter((entry) => {
    if (role !== 'all' && entry.role !== role) return false;
    if (naturalAction && !naturalKeys.has(entry.key)) return false;
    if (values.group && entry.naturalActions.group !== values.group) return false;
    if (values.variant && entry.naturalActions.variant !== values.variant) return false;
    if (values.pace && entry.naturalProfile.pace !== values.pace) return false;
    if (values.posture && entry.naturalProfile.entry?.posture !== values.posture) return false;
    if (values.family && entry.family !== values.family) return false;
    if (values.phase && !entry.phases.includes(values.phase)) return false;
    if (values.tag && !entry.descriptionTags.includes(values.tag)) return false;
    if (values.direction && entry.measured.direction !== values.direction) return false;
    if (
      (values.action || values.evidence) &&
      !entry.actionCandidates.some(
        ([id, tier]) =>
          (!values.action || id === values.action) &&
          (!values.evidence || tier === values.evidence),
      )
    )
      return false;
    if (
      minSpeed !== null &&
      (entry.measured.meanSpeedMps === null || entry.measured.meanSpeedMps < minSpeed)
    )
      return false;
    if (values.reviewed && !entry.reviewedRoles && !entry.poseReview) return false;
    if (values.clue && !entry.physicalClues?.some((clue) => clue.use === values.clue)) return false;
    if (values.cue && !entry.cues?.includes(values.cue)) return false;
    if (values['with-partner'] && !entry.possiblePartners) return false;
    if (values.use && !hasRole(entry.usage.roles, values.use)) return false;
    return true;
  });
  if (joinFrom || joinInto) {
    matches = rankJoins(sport, matches, joinFrom ?? joinInto, !!joinInto);
  } else if (naturalAction) {
    const priority = new Map([...naturalKeys].map((key, index) => [key, index]));
    matches.sort((a, b) => priority.get(a.key) - priority.get(b.key));
  }
  if (values.unique) {
    const groups = new Set();
    matches = matches.filter((entry) => {
      if (groups.has(entry.exactGroup)) return false;
      groups.add(entry.exactGroup);
      return true;
    });
  }
  const shown = matches.slice(0, limit);
  const timing = values.timing ? read(`${folder}/${sport}-motion-timing.json`) : null;
  console.log(
    JSON.stringify(
      {
        ...(naturalAction
          ? {
              action: {
                id: naturalAction.id,
                evidence: naturalAction.evidence,
                description: naturalAction.description,
                role: naturalAction.role,
                target: naturalAction.target,
                context: naturalAction.context,
                fits: naturalAction.fits,
              },
            }
          : {}),
        matches: matches.length,
        entries: timing
          ? shown.map((entry) => ({ ...entry, timing: timing[entry.exactGroup] }))
          : shown,
      },
      null,
      2,
    ),
  );
}
