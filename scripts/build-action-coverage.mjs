#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as definitions from './animation-action-rules.mjs';
const repo = fileURLToPath(new URL('..', import.meta.url));
const folder = path.join(repo, 'docs/action-coverage');
const tiers = { description: 3, context: 2, component: 1 };
const rx = (pattern, text) => new RegExp(pattern, 'i').test(text);
const unique = (values) => [...new Set(values)];
const finite = (...values) => values.filter(Number.isFinite);
function profile(r) {
  const m = r.measurements,
    t = m.horizontalTravel,
    h = m.hands;
  const overhead = finite(h.left?.aboveHeadSampleFraction, h.right?.aboveHeadSampleFraction);
  const stageHints = [];
  for (const [pattern, hint] of [
    ['airborne', 'airborne'],
    ['land(?:ing)?', 'landing'],
    ['takeoff|into (?:a )?jump|crouch.*jump', 'takeoff'],
    ['ris(?:e|es|ing).*ground|get.*up|ground.*rise', 'ground-recovery'],
    ['seated|lying|floor|ground', 'ground-or-seated'],
    ['stance|pose', 'pose-or-stance'],
  ])
    if (rx(pattern, r.description.name)) stageHints.push(hint);
  const reliable = m.heading.initialReliable && m.heading.reliableSampleFraction >= 0.8;
  const x = t.netInInitialBodyFrameM[0],
    z = t.netInInitialBodyFrameM[2];
  return {
    descriptionStageHints: stageHints,
    travelM: t.pathLengthM,
    speedMps: t.meanSpeedMps,
    overheadFraction: overhead.length ? Math.max(...overhead) : null,
    headingReliable: reliable,
    absoluteTurnDegrees: reliable ? Math.abs(m.heading.changeDegrees) : null,
    lateralMotion:
      reliable && Math.abs(x) > 0.15 && Math.abs(x) > 0.4 * Math.abs(z)
        ? x > 0
          ? 'right'
          : 'left'
        : 'not-established',
    travelBand: t.pathLengthM <= 0.15 ? 'limited-travel' : 'traveling',
    durationBand:
      r.durationSeconds < 0.5
        ? 'under-half-second'
        : r.durationSeconds < 1.5
          ? 'half-to-one-and-half-seconds'
          : 'over-one-and-half-seconds',
    armElevation: overhead.length
      ? h.left?.aboveHeadSampleFraction > 0.2
        ? h.right?.aboveHeadSampleFraction > 0.2
          ? 'both'
          : 'left'
        : h.right?.aboveHeadSampleFraction > 0.2
          ? 'right'
          : 'neither'
      : 'not-measured',
    endpointRmsM: m.endpointPose.rmsDifferenceM,
    turnDegrees: reliable ? Math.abs(m.heading.changeDegrees) : null,
    poseEndpointRmsM: m.endpointPose.rmsDifferenceM,
    constant: r.constantSkeletalTracks,
  };
}
function condition(c, r, p) {
  if (c.source === 'description')
    return rx(c.pattern, r.description.name)
      ? {
          source: c.source,
          pattern: c.pattern,
          observed: r.description.name,
          existingConfidence: r.description.confidence,
        }
      : null;
  if (c.source === 'bank')
    return c.values.includes(r.library)
      ? { source: c.source, requestedBanks: c.values, observed: r.library }
      : null;
  if (c.source === 'event-name') {
    const events = r.events.filter((e) => e.name && rx(c.pattern, e.name));
    return events.length
      ? {
          source: c.source,
          pattern: c.pattern,
          observed: unique(events.map((e) => e.name)),
          timing: events.every((e) => Number.isFinite(e.time)) ? 'timed' : 'untimed',
        }
      : null;
  }
  const value = p[c.field];
  if (!Number.isFinite(value)) return null;
  const ok = {
    gt: () => value > c.value,
    gte: () => value >= c.value,
    lt: () => value < c.value,
    lte: () => value <= c.value,
  }[c.op]();
  return ok
    ? { source: c.source, field: c.field, observed: value, comparison: c.op, threshold: c.value }
    : null;
}
function match(r, a) {
  if (!a.roles.includes(r.role)) return null;
  if (rx(definitions.commonExclusions.referencePose, r.description.name)) return null;
  if (
    a.priority === 'core' &&
    r.role === 'player' &&
    definitions.commonExclusions.playerCoreBanks.includes(r.library)
  )
    return null;
  if (r.constantSkeletalTracks && !a.allowConstant) return null;
  if (a.excludeDescription && rx(a.excludeDescription, r.description.name)) return null;
  if (a.excludeCategories?.includes(r.description.category)) return null;
  if (
    (a.id.startsWith('move.') || a.id === 'defense.shuffle') &&
    (rx('fall|tumble|ground|floor|seated', r.description.name) ||
      ['fall', 'ground', 'ground-recovery', 'recovery'].includes(r.description.category))
  )
    return null;
  const p = profile(r),
    evidence = [];
  for (const rule of a.rules) {
    const facts = rule.all.map((c) => condition(c, r, p));
    if (facts.every(Boolean))
      evidence.push({ rule: rule.id, tier: rule.tier, explanation: rule.explanation, facts });
  }
  if (!evidence.length) return null;
  const tier = evidence.map((e) => e.tier).sort((a, b) => tiers[b] - tiers[a])[0];
  const preferences = (a.rankingPreferences || [])
    .filter((pref) => pref.all.every((c) => condition(c, r, p)))
    .map((pref) => ({ rule: pref.id, explanation: pref.explanation }));
  return {
    key: r.key,
    exactGroup: r.exactMotion.group,
    tier,
    evidence,
    preferences,
    profile: p,
    record: r,
  };
}
function priority(a, b) {
  return (
    tiers[b.tier] - tiers[a.tier] ||
    b.preferences.length - a.preferences.length ||
    b.evidence.filter((e) => e.tier === b.tier).length -
      a.evidence.filter((e) => e.tier === a.tier).length ||
    a.key.localeCompare(b.key)
  );
}
function tokens(c) {
  return [
    c.profile.travelBand,
    'duration:' + c.profile.durationBand,
    'arm-elevation:' + c.profile.armElevation,
    'lateral:' + c.profile.lateralMotion,
    'rig:' + c.record.compatibility,
    ...c.profile.descriptionStageHints.map((x) => 'description-stage:' + x),
  ];
}
function shortlist(candidates, max = 5) {
  const remaining = [...candidates].sort(priority),
    chosen = [],
    seen = new Set(),
    neighborhoods = new Set();
  while (remaining.length && chosen.length < max) {
    // Prefer the strongest remaining evidence tier, then additional observed coverage.
    const topTier = remaining[0].tier;
    const bestPreferences = remaining[0].preferences.length;
    const eligible = remaining.filter(
      (c) => c.tier === topTier && c.preferences.length === bestPreferences,
    );
    eligible.sort((a, b) => {
      const newA = tokens(a).filter((t) => !seen.has(t)).length,
        newB = tokens(b).filter((t) => !seen.has(t)).length;
      const repeatA = a.neighborhood && neighborhoods.has(a.neighborhood) ? 1 : 0,
        repeatB = b.neighborhood && neighborhoods.has(b.neighborhood) ? 1 : 0;
      return (
        b.evidence.filter((e) => e.tier === b.tier).length -
          a.evidence.filter((e) => e.tier === a.tier).length ||
        repeatA - repeatB ||
        newB - newA ||
        priority(a, b)
      );
    });
    const next = eligible[0],
      added = tokens(next).filter((t) => !seen.has(t));
    remaining.splice(remaining.indexOf(next), 1);
    chosen.push({
      ...next,
      selectionReason:
        'Evidence tier ' +
        next.tier +
        '; ' +
        (added.length
          ? 'adds observed ' + added.join(', ')
          : 'additional candidate within the same observed profile'),
    });
    for (const t of tokens(next)) seen.add(t);
    if (next.neighborhood) neighborhoods.add(next.neighborhood);
  }
  return chosen;
}
function describe(c) {
  const r = c.record;
  return {
    key: c.key,
    exactGroup: c.exactGroup,
    matchedAliasCount: c.matchedAliasCount,
    matchingAliases: c.matchingAliases,
    name: r.description.name,
    descriptionConfidence: r.description.confidence,
    category: r.description.category,
    role: r.role,
    library: r.library,
    file: r.file,
    clip: r.clip,
    tier: c.tier,
    evidence: c.evidence,
    rankingPreferences: c.preferences,
    observedProfile: c.profile,
    durationSeconds: r.durationSeconds,
    loopFlag: r.loop,
    eventKinds: unique(r.events.map((e) => e.name || 'numeric-kind:' + e.kind)),
    selectionReason: c.selectionReason || null,
    missingInformation: [
      'No new visual confirmation',
      'Complete action versus sequence ingredient is unconfirmed',
      'Action handedness, ball-contact timing and partner pairing are not inferred from generic hand tags or body ranges',
    ],
  };
}
function variant(id, c) {
  const r = c.record,
    p = c.profile;
  if (id === 'limited-travel' || id === 'traveling')
    return {
      matches: p.travelBand === id,
      basis: 'Measured clip root path; not confirmation of the full action movement state.',
    };
  if (id === 'lateral-left' || id === 'lateral-right')
    return {
      matches: p.lateralMotion === id.slice(8),
      basis: 'Measured initial-body-frame lateral root travel; not a defensive assignment.',
    };
  if (id === 'turn-small' || id === 'turn-large')
    return {
      matches:
        p.absoluteTurnDegrees !== null &&
        (id === 'turn-small'
          ? p.absoluteTurnDegrees >= 15 && p.absoluteTurnDegrees <= 45
          : p.absoluteTurnDegrees > 45),
      basis: 'Measured heading change with reliable heading coverage.',
    };
  if (id === 'left-hand-rig' || id === 'right-hand-rig')
    return {
      matches: r.rig.includes(id.startsWith('left') ? 'left_hand' : 'right_hand'),
      basis: 'Compatible hand attachment skeleton, not ball-action handedness.',
    };
  if (id === 'fall-forward-description' || id === 'fall-backward-description')
    return {
      matches: rx(
        id.includes('forward')
          ? 'fall.*forward|forward.*(?:fall|tumble)'
          : 'fall.*backward|backward.*fall',
        r.description.name,
      ),
      basis: 'Existing description names the fall direction.',
    };
  return {
    matches: false,
    basis:
      'The available descriptions and metadata do not establish this functional variant. Generic hand tags, elevated hands and foot movement are insufficient.',
  };
}
function family(a, records, neighborhood) {
  const matched = records.map((r) => match(r, a)).filter(Boolean),
    groups = new Map();
  for (const c of matched) {
    if (!groups.has(c.exactGroup)) groups.set(c.exactGroup, []);
    groups.get(c.exactGroup).push(c);
  }
  const canonical = [];
  for (const aliases of groups.values()) {
    aliases.sort(priority);
    const c = aliases[0];
    c.matchingAliases = aliases.map((x) => x.key);
    c.matchedAliasCount = aliases.length;
    c.neighborhood = neighborhood.get(c.exactGroup) || null;
    canonical.push(c);
  }
  const supported = canonical.filter((c) => c.tier !== 'component').sort(priority),
    components = canonical.filter((c) => c.tier === 'component').sort(priority);
  const variants = a.requiredVariants.map((id) => {
    const eligible = supported.filter((c) => variant(id, c).matches);
    const explanation = supported[0]
      ? variant(id, supported[0]).basis
      : 'No evidence-backed action pool is available to support this variant.';
    return {
      id,
      status: eligible.length ? 'observed-support-only' : 'unconfirmed',
      candidateMotionGroups: eligible.length,
      basis: explanation,
      shortlist: shortlist(eligible, 3).map(describe),
    };
  });
  return {
    id: a.id,
    name: a.name,
    roles: a.roles,
    priority: a.priority,
    status: supported.length
      ? 'candidate-pool'
      : components.length
        ? 'component-pool-only'
        : 'no-matching-evidence',
    meaning: 'Screening candidates only; no gameplay-ready actions or removals are approved.',
    counts: {
      matchedExports: matched.length,
      supportedMotionGroups: supported.length,
      componentOnlyMotionGroups: components.length,
    },
    candidatePool: supported.map((c) => ({
      key: c.key,
      exactGroup: c.exactGroup,
      tier: c.tier,
      matchedRules: c.evidence.map((e) => e.rule),
    })),
    componentPool: components.map((c) => ({
      key: c.key,
      exactGroup: c.exactGroup,
      tier: c.tier,
      matchedRules: c.evidence.map((e) => e.rule),
    })),
    shortlist: shortlist(supported).map(describe),
    componentShortlist: shortlist(components, 3).map(describe),
    requiredVariants: variants,
    missingInformation: a.needs,
    selectionNotes: [
      'Pools deduplicate motion after matching descriptions and metadata; the best supported alias is retained per action.',
      'Named event cues and bank membership are associations, not proof of action stage, outcome, partner alignment or ball timing.',
      'No candidates means no sufficient current evidence, not proof that the asset collection lacks the action.',
    ],
  };
}
const table = (head, rows) =>
  '| ' +
  head.join(' | ') +
  ' |\n| ' +
  head.map(() => '---').join(' | ') +
  ' |\n' +
  rows
    .map((r) => '| ' + r.map((x) => String(x).replaceAll('|', '/')).join(' | ') + ' |')
    .join('\n') +
  '\n';
const totals = {};
fs.mkdirSync(folder, { recursive: true });
for (const sport of ['basketball', 'football']) {
  const source = JSON.parse(
      fs.readFileSync(path.join(repo, 'docs/animation-inventory', sport + '.json')),
    ),
    neighborhood = new Map();
  for (const group of source.similarMotionGroups)
    for (const m of group.members) {
      const r = source.clips.find((r) => r.key === m.key);
      neighborhood.set(r.exactMotion.group, group.id);
    }
  const actions = definitions[sport].map((a) => family(a, source.clips, neighborhood));
  const summary = {
    families: actions.length,
    coreFamilies: actions.filter((a) => a.priority === 'core').length,
    candidatePools: actions.filter((a) => a.status === 'candidate-pool').length,
    componentOnlyPools: actions.filter((a) => a.status === 'component-pool-only').length,
    noMatchingEvidence: actions.filter((a) => a.status === 'no-matching-evidence').length,
    unconfirmedFunctionalVariants: actions
      .flatMap((a) => a.requiredVariants)
      .filter((v) => v.status === 'unconfirmed').length,
    shortlistedDistinctMotionGroups: unique(
      actions
        .flatMap((a) => [...a.shortlist, ...a.requiredVariants.flatMap((v) => v.shortlist)])
        .map((c) => c.exactGroup),
    ).length,
  };
  const output = {
    sport,
    scope:
      'Proposed action coverage and candidate shortlists from existing descriptions, metadata and measurements only.',
    sourceInventory: '../animation-inventory/' + sport + '.json',
    constraints: {
      newVisualConfirmation: false,
      assetChanges: false,
      runtimeSelection: false,
      arbitraryClipCountTarget: false,
    },
    method: {
      evidenceTiers: {
        description:
          'Existing words directly name the requested physical motion; confidence is preserved.',
        context:
          'Named event association and/or bank membership, optionally with measured motion support.',
        component: 'Physical ingredients only; no sufficient action association.',
      },
      familyShortlistMaximum: 5,
      observedVariantShortlistMaximum: 3,
      componentShortlistMaximum: 3,
      diversity:
        'Evidence tier and documented ranking preferences first, then observed travel, duration, arm-elevation, lateral movement and compatible rig coverage; similar neighborhoods are deprioritized when alternatives exist.',
      status:
        'All results are unconfirmed for gameplay integration. Candidate-pool does not mean complete action coverage.',
    },
    summary,
    actions,
  };
  fs.writeFileSync(path.join(folder, sport + '.json'), JSON.stringify(output, null, 2) + '\n');
  totals[sport] = summary;
  let md =
    '# ' +
    sport[0].toUpperCase() +
    sport.slice(1) +
    ' action coverage\n\nThis is a proposed action map, not an approved animation set. No new visual confirmation or asset changes were made. Counts use distinct motion groups after matching all aliases. Families overlap.\n\n';
  md += table(
    [
      'Action ID',
      'Required family',
      'Priority',
      'Status',
      'Supported groups',
      'Component-only groups',
    ],
    actions.map((a) => [
      a.id,
      a.name,
      a.priority,
      a.status,
      a.counts.supportedMotionGroups,
      a.counts.componentOnlyMotionGroups,
    ]),
  );
  md += '\n## Shortlists and gaps\n\n';
  for (const a of actions) {
    md +=
      '### ' +
      a.id +
      ' — ' +
      a.name +
      '\n\n' +
      a.status +
      '. ' +
      a.counts.supportedMotionGroups +
      ' supported candidate groups; ' +
      a.counts.componentOnlyMotionGroups +
      ' component-only groups.\n\n';
    if (a.shortlist.length)
      md +=
        table(
          [
            'Candidate key',
            'Existing description',
            'Evidence tier',
            'Seconds',
            'Root travel m',
            'Reason',
          ],
          a.shortlist.map((c) => [
            c.key,
            c.name,
            c.tier,
            c.durationSeconds,
            c.observedProfile.travelM,
            c.evidence.map((e) => e.explanation).join(' '),
          ]),
        ) + '\n';
    else
      md +=
        'No action-supported shortlist. Physical components, where available, are listed separately below. This does not establish that the action is absent from the assets.\n\n';
    if (a.componentShortlist.length)
      md +=
        'Component examples only:\n\n' +
        table(
          ['Component key', 'Existing description', 'Why it is insufficient'],
          a.componentShortlist.map((c) => [
            c.key,
            c.name,
            c.evidence.map((e) => e.explanation).join(' '),
          ]),
        ) +
        '\n';
    if (a.requiredVariants.length)
      md +=
        table(
          ['Requested variant', 'Evidence status', 'Supported groups'],
          a.requiredVariants.map((v) => [v.id, v.status, v.candidateMotionGroups]),
        ) + '\n';
    md += 'Still needed: ' + a.missingInformation.join('; ') + '.\n\n';
  }
  fs.writeFileSync(path.join(folder, sport + '.md'), md);
}
fs.writeFileSync(
  path.join(folder, 'rules.json'),
  JSON.stringify(
    {
      exclusions: definitions.commonExclusions,
      basketball: definitions.basketball,
      football: definitions.football,
    },
    null,
    2,
  ) + '\n',
);
fs.writeFileSync(path.join(folder, 'summary.json'), JSON.stringify(totals, null, 2) + '\n');
console.log(JSON.stringify(totals, null, 2));
let overview =
  '# Proposed action coverage and shortlists\n\nThis pass organizes the existing inventory into requirements and traceable candidate pools. It does not confirm gameplay suitability, select a runtime library or remove assets. No new visual confirmation was performed.\n\n';
overview += table(
  [
    'Sport',
    'Requirements',
    'Core requirements',
    'With candidate pools',
    'Components only',
    'No matching evidence',
    'Distinct motions in supported shortlists',
  ],
  Object.entries(totals).map(([s, t]) => [
    s,
    t.families,
    t.coreFamilies,
    t.candidatePools,
    t.componentOnlyPools,
    t.noMatchingEvidence,
    t.shortlistedDistinctMotionGroups,
  ]),
);
overview +=
  '\nRequirements include physical movement families, specific gameplay subtypes, attachments and secondary behavior. Counts are not a completion percentage. Candidate pools and shortlists overlap across requirements; their sizes cannot be added to obtain an asset count. Shortlist totals include supported variant examples and secondary roles, and are not target library sizes.\n\n';
overview +=
  '## Read the results\n\n- [Basketball matrix and shortlists](basketball.md)\n- [Football matrix and shortlists](football.md)\n- [Evidence tiers, selection method and queries](README.md)\n- [Complete reproducible rules](rules.json)\n- [Integrity and evidence checks](verification.json)\n\nThe sport JSON files retain complete matched pools, the selected aliases, candidate evidence, ranking preferences, requested variant coverage and explicit missing information.\n\n';
overview +=
  '## What the evidence currently supports\n\nBasketball supplies bank/event associations for general passing, shooting, receiving, dribbling, dunk/rim interaction, steals and some contact/blocking material. Specific pass subtypes, layups, rebounds, set/free throws and crossovers are not established by those broad associations alone. A pickup candidate has co-occurring catch/dribble cues, but the event order and pickup purpose remain unknown.\n\nFootball supplies physical descriptions for locomotion, turning, stances, jumping, falls and recovery. Current descriptions and interpreted metadata do not establish snaps, handoffs, throws, receiving, block engagements or tackles. Relevant reaches, arm swings, crouched movement and falls are listed separately as components. They are not promoted into action-supported shortlists. Missing evidence does not prove that the required motions are absent from the collection.\n\nFunctional handedness, takeoff foot, ball-contact height and partner alignment remain explicitly unconfirmed where they cannot be bound to an action. The measured variants describe clip travel and body motion, not a complete gameplay result.\n\n## Next use\n\nUse the small shortlists to plan later confirmation and sequence assembly, and use the full pools to find alternatives when a candidate fails. There is no proposed compaction or deletion list in this deliverable.\n';
fs.writeFileSync(path.join(folder, 'REPORT.md'), overview);
