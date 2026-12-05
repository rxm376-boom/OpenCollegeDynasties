#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('..', import.meta.url));
const value = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? null : process.argv[i + 1];
};
const sport = value('--sport');
assert(['football', 'basketball'].includes(sport), 'Use --sport football or --sport basketball');
const source = path.resolve(
  value('--inventory') || path.join(repo, 'docs/animation-inventory', sport + '.json'),
);
const data = JSON.parse(fs.readFileSync(source));
const actionId = value('--action');
let actionKeys = null;
if (actionId) {
  const coverage = JSON.parse(
    fs.readFileSync(path.join(repo, 'docs/action-coverage', sport + '.json')),
  );
  const action = coverage.actions.find((a) => a.id === actionId);
  assert(action, 'Unknown action ID');
  const pool = process.argv.includes('--components') ? action.componentPool : action.candidatePool;
  actionKeys = new Set(pool.map((c) => c.key));
}
assert(!process.argv.includes('--components') || actionId, '--components requires --action');
const includes = (text, needle) =>
  !needle || String(text).toLowerCase().includes(needle.toLowerCase());
const min = (name, x) => value(name) === null || x >= Number(value(name));
const max = (name, x) => value(name) === null || x <= Number(value(name));
const similar = value('--similar-group')
  ? data.similarMotionGroups.find((g) => g.id === value('--similar-group'))
  : null;
if (value('--similar-group')) assert(similar, 'Unknown similar-motion group');
const groupMembers = similar ? new Set(similar.members.map((m) => m.key)) : null;
const filtered = data.clips.filter(
  (r) =>
    (!actionKeys || actionKeys.has(r.key)) &&
    (!value('--role') || r.role === value('--role')) &&
    (!value('--library') || r.library === value('--library')) &&
    (!value('--category') || r.description.category === value('--category')) &&
    includes(r.description.name, value('--name')) &&
    includes(r.key, value('--clip')) &&
    (!value('--signal') || r.signals.some((s) => s.name === value('--signal'))) &&
    (!value('--event') ||
      r.events.some((e) => includes(e.name || 'numeric-kind:' + e.kind, value('--event')))) &&
    (!process.argv.includes('--unique') || actionKeys || r.exactMotion.representative === r.key) &&
    (!process.argv.includes('--constant') || r.constantSkeletalTracks) &&
    (!process.argv.includes('--moving') || !r.constantSkeletalTracks) &&
    (!groupMembers || groupMembers.has(r.exactMotion.representative)) &&
    min('--min-duration', r.durationSeconds) &&
    max('--max-duration', r.durationSeconds) &&
    min('--min-speed', r.measurements.horizontalTravel.meanSpeedMps) &&
    max('--max-speed', r.measurements.horizontalTravel.meanSpeedMps) &&
    min('--min-travel', r.measurements.horizontalTravel.pathLengthM) &&
    max('--max-travel', r.measurements.horizontalTravel.pathLengthM),
);
const sorts = {
  duration: (r) => r.durationSeconds,
  speed: (r) => r.measurements.horizontalTravel.meanSpeedMps,
  travel: (r) => r.measurements.horizontalTravel.pathLengthM,
  closure: (r) => r.measurements.endpointPose.rmsDifferenceM,
};
const sort = value('--sort') || 'duration';
assert(sort in sorts, 'Use --sort duration, speed, travel or closure');
filtered.sort(
  (a, b) =>
    (sorts[sort](a) - sorts[sort](b)) * (process.argv.includes('--descending') ? -1 : 1) ||
    a.key.localeCompare(b.key),
);
const rows = filtered.slice(0, Number(value('--limit') || 20)).map((r) =>
  process.argv.includes('--detail')
    ? r
    : {
        key: r.key,
        name: r.description.name,
        category: r.description.category,
        role: r.role,
        durationSeconds: r.durationSeconds,
        loop: r.loop,
        constantTracks: r.constantSkeletalTracks,
        horizontalPathLengthM: r.measurements.horizontalTravel.pathLengthM,
        meanHorizontalSpeedMps: r.measurements.horizontalTravel.meanSpeedMps,
        endpointPoseRmsM: r.measurements.endpointPose.rmsDifferenceM,
        exactGroup: r.exactMotion.group,
        exactCopies: r.exactMotion.members,
        signals: r.signals.map((s) => s.basis + ':' + s.name),
        eventKinds: [...new Set(r.events.map((e) => e.name || 'numeric-kind:' + e.kind))],
      },
);
console.log(
  JSON.stringify(
    {
      sport,
      ...(actionId
        ? {
            action: actionId,
            pool: process.argv.includes('--components')
              ? 'components-only'
              : 'supported-candidates',
          }
        : {}),
      matched: filtered.length,
      shown: rows.length,
      scope: 'Inventory candidates; no new visual confirmation or gameplay suitability claim.',
      clips: rows,
    },
    null,
    2,
  ),
);
