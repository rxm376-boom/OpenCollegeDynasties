#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('..', import.meta.url)),
  folder = path.join(repo, 'docs/animation-inventory'),
  assets = path.join(repo, 'public/assets/players');
const number = (n) => Number(n.toFixed(3));
const table = (headers, rows) =>
  '| ' +
  headers.join(' | ') +
  ' |\n| ' +
  headers.map(() => '---').join(' | ') +
  ' |\n' +
  rows.map((r) => '| ' + r.join(' | ') + ' |').join('\n') +
  '\n';
const loaded = {};
for (const sport of ['football', 'basketball'])
  loaded[sport] = JSON.parse(fs.readFileSync(path.join(folder, sport + '.json')));
const roleRows = [],
  resourceRows = [];
for (const [sport, d] of Object.entries(loaded)) {
  const byKey = new Map(d.clips.map((r) => [r.key, r]));
  const catalog = JSON.parse(fs.readFileSync(path.join(assets, sport, 'catalog.json')));
  for (const [role, s] of Object.entries(d.summary.roles))
    roleRows.push([
      sport,
      role,
      s.exports,
      s.exactMotionGroups,
      s.duplicateExportsWithinCompatibility,
      s.constantSkeletalTrackExports,
      s.durationsSeconds.median,
    ]);
  const files = [];
  function walk(p) {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const f = path.join(p, e.name);
      if (e.isDirectory()) walk(f);
      else files.push(f);
    }
  }
  walk(path.join(assets, sport));
  resourceRows.push([
    sport,
    files.filter((f) => f.endsWith('.glb') && !f.includes('/animations/')).length,
    files.filter((f) => f.endsWith('.glb') && f.includes('/animations/')).length,
    files.filter((f) => f.endsWith('.png')).length,
    number(files.reduce((s, f) => s + fs.statSync(f).size, 0) / 1048576),
  ]);
  const rows = d.summary.libraries.map((l) => {
    const bank = catalog.animations.find(
      (a) =>
        a.id === l.library &&
        (sport === 'football' || a.rig === (l.role === 'staff' ? 'staff' : 'player')),
    );
    return [
      l.library,
      l.role,
      l.exports,
      l.exactRepresentatives,
      l.constantTracks,
      number(l.durationSeconds.median),
      number(l.medianHorizontalSpeedMps),
      bank.motionSummary || l.library,
    ];
  });
  const player = d.clips.filter((r) => r.role === 'player');
  const cues = {};
  for (const r of player)
    for (const sig of r.signals)
      if (sig.basis === 'named-event-tag') cues[sig.name] = (cues[sig.name] || 0) + 1;
  const desc = Object.entries(d.summary.roles.player.descriptions).sort((a, b) => b[1] - a[1]);
  const near = d.similarMotionGroups.map((g) => ({ g, role: byKey.get(g.representative).role }));
  const examples = near
    .filter((x) => x.role === 'player')
    .slice(0, 8)
    .map(({ g }) => {
      const r = byKey.get(g.representative);
      return [
        g.id,
        r.description.name,
        g.members.length,
        g.representative,
        number(Math.max(...g.members.map((m) => m.poseRmsM))),
      ];
    });
  const largest = [...d.exactMotionGroups]
    .filter((g) => g.members.length > 1)
    .sort((a, b) => b.members.length - a.members.length)
    .slice(0, 8)
    .map((g) => [
      g.id,
      byKey.get(g.representative).role,
      byKey.get(g.representative).description.name,
      g.members.length,
      g.representative,
    ]);
  let text =
    '# ' +
    sport[0].toUpperCase() +
    sport.slice(1) +
    ' motion inventory\n\nNo new visual confirmation, action assignment, clip removal or asset changes are part of this inventory. Existing descriptions retain their prior confidence.\n\n';
  text +=
    '## Library coverage\n\n' +
    table(
      [
        'Library',
        'Role',
        'Exports',
        'Exact groups represented',
        'Constant tracks',
        'Median seconds',
        'Median travel m/s',
        'Existing bank summary',
      ],
      rows,
    ) +
    '\nExact groups can span libraries; library counts are not additive. Constant means numerically constant skeletal TRS within the documented tolerance, not unnecessary.\n\n';
  text +=
    '## Existing player descriptions\n\n' +
    table(['Description category', 'Exports'], desc) +
    '\nThese are existing descriptive categories, not a complete gameplay action map.\n\n';
  text +=
    '## Measured player distribution\n\n' +
    table(
      ['Measure', 'Minimum', 'Median', '95th percentile', 'Maximum'],
      [
        [
          'Duration (s)',
          ...['min', 'median', 'p95', 'max'].map((k) =>
            number(d.summary.roles.player.durationsSeconds[k]),
          ),
        ],
        [
          'Horizontal travel (m)',
          ...['min', 'median', 'p95', 'max'].map((k) =>
            number(d.summary.roles.player.horizontalPathLengthM[k]),
          ),
        ],
        [
          'Mean horizontal speed (m/s)',
          ...['min', 'median', 'p95', 'max'].map((k) =>
            number(d.summary.roles.player.meanHorizontalSpeedMps[k]),
          ),
        ],
        [
          'Endpoint pose RMS (m)',
          ...['min', 'median', 'p95', 'max'].map((k) =>
            number(d.summary.roles.player.endpointPoseRmsM[k]),
          ),
        ],
      ],
    ) +
    '\n';
  text +=
    player.filter((r) => r.durationSeconds < 0.5).length +
    ' player exports are shorter than half a second. Short duration does not establish that a clip is incomplete or dispensable.\n\n';
  text +=
    player.filter((r) => r.signals.some((s) => s.name === 'close-endpoint-pose-candidate')).length +
    ' player exports have close measured endpoint positions/orientations under the stated screening thresholds. This does not establish a seamless loop.\n\n';
  const event = d.summary.roles.player.eventCoverage;
  text +=
    '## Event information\n\nPlayer clips with events: ' +
    event.clipsWithEvents +
    '. Timed events: ' +
    event.timedEvents +
    '. Untimed events: ' +
    event.untimedEvents +
    '.\n\n';
  text +=
    sport === 'basketball'
      ? table(
          ['Named-tag cue', 'Player exports carrying cue'],
          Object.entries(cues).sort((a, b) => b[1] - a[1]),
        ) +
        '\nA clip may carry several cues. Sound-event names are classification hints; no audio files are loaded. Hand tags do not establish possession or dominant handedness. Event timestamps are absent in these exports.\n\n'
      : 'All player event kinds are numeric. Their times are available, but this inventory does not assign catch, release, contact or other meanings to the codes.\n\n';
  text +=
    '## Exact duplicate examples\n\n' +
    table(
      ['Group', 'Role', 'Representative description', 'Copies', 'Representative key'],
      largest,
    ) +
    '\nExact equality compares skeletal rest hierarchy and TRS tracks, including key times and interpolation. Events are retained separately; equality is not gameplay equivalence.\n\n';
  text +=
    '## Similar-motion candidates\n\n' +
    table(
      ['Role', 'Representative-centered groups', 'Exact representatives included'],
      Object.keys(d.summary.roles).map((role) => [
        role,
        near.filter((x) => x.role === role).length,
        near.filter((x) => x.role === role).reduce((s, x) => s + x.g.members.length, 0),
      ]),
    ) +
    '\n' +
    table(
      [
        'Group',
        'Representative description',
        'Representatives in group',
        'Representative key',
        'Maximum pose RMS to representative (m)',
      ],
      examples,
    ) +
    '\nThese conservative numerical neighborhoods are review candidates only. No equivalence, visual acceptance or removal decision follows from membership. Every member is compared to the representative; transitive chains are not used.\n\n';
  text +=
    '## Remaining information gaps\n\n- Suitability for specific gameplay actions remains unconfirmed.\n- Short clips may be poses, transitions, partial actions or complete actions.\n- Ball-event timing and partner alignment need separate confirmation on selected actions.\n- Low-foot-speed windows are measurements relative to this clip, not confirmed ground contacts.\n- Similarity screening does not identify every stylistic variant or redundancy.\n';
  fs.writeFileSync(path.join(folder, sport + '.md'), text);
}
let report =
  '# Character asset and motion inventory\n\nThis is an inventory of the current package using existing descriptions, stored metadata and numerical measurements. It adds no new visual confirmation and makes no selection or removal decisions.\n\n';
report +=
  '## Asset resources\n\n' +
  table(
    ['Sport', 'Model GLBs', 'Animation GLBs', 'Unique PNG files', 'Sport directory MiB'],
    resourceRows,
  ) +
  '\nModel counts include the retained modular player/hair/staff resources. Texture counts cover the selected sport directory. File size includes its metadata; these are package resources, not simultaneously rendered characters. No appearance controls were relabeled.\n\n';
report +=
  '## Animation coverage\n\n' +
  table(
    [
      'Sport',
      'Role',
      'Exports',
      'Exact motion groups',
      'Duplicate exports',
      'Constant skeletal tracks',
      'Median duration (s)',
    ],
    roleRows,
  ) +
  '\nExact-group counts are specific to compatible rigs and do not count authored gameplay actions. Duplicates, constant poses, short clips and similar-motion groups overlap; they cannot be added together as potential cuts.\n\n';
report +=
  '## Findings\n\n- Football player exports contain 1,124 exact duplicates: 4,120 exports represent 2,996 exact motion payloads.\n- Basketball player exports contain 203 exact duplicates: 2,164 exports represent 1,961 exact motion payloads.\n- The 188 repeated basketball player rest-pose exports are one exact group, already accounted for in the duplicate count. Other constant poses may be useful authored stances.\n- Basketball named event tags narrow action candidates, but all event times in these exports are absent.\n- Football has timed numeric event codes, stored loop flags, and measured ball-grip markers; the event code meanings remain unassigned here.\n- Conservative similarity groups are additional investigation candidates, not a proposed compact set. Their low count does not establish that the remaining motions are all necessary.\n- No asset or animation was removed or modified.\n\n';
report +=
  '## Read and query\n\n- [Football report](football.md) and [basketball report](basketball.md): libraries, categories, distributions, metadata cues and duplicate examples.\n- [Summary JSON](summary.json): aggregate measurements and coverage.\n- `football.json` and `basketball.json`: complete per-clip data, exact groups and similar-motion groups. These machine-readable files use compact JSON to reduce size; query them rather than loading the entire collection into an LLM prompt.\n- [Method and query instructions](README.md).\n';
const verificationPath = path.join(folder, 'verification.json');
if (fs.existsSync(verificationPath)) {
  const v = JSON.parse(fs.readFileSync(verificationPath));
  report +=
    '\n## Verification\n\nThe inventory covers ' +
    Object.values(v.sports).reduce((s, x) => s + x.exports, 0) +
    ' exports and ' +
    Object.values(v.sports).reduce((s, x) => s + x.measuredSamples, 0) +
    ' sampled poses. All track targets bind to their measurement rigs. Standard GLTFLoader/AnimationMixer checks cover one clip from each of ' +
    v.standardLoaderCases.length +
    ' libraries; the maximum world-position discrepancy after report rounding is ' +
    Math.max(...v.standardLoaderCases.map((c) => c.maxWorldPositionErrorM)).toExponential(3) +
    ' metres. No new visual review was performed.\n\nSee [verification.json](verification.json) for the coverage and playback cases.\n';
}
fs.writeFileSync(path.join(folder, 'REPORT.md'), report);
console.log('Wrote both sport reports and REPORT.md');
