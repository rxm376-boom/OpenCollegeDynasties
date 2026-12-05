import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../..', import.meta.url)),
  root = path.join(repo, 'docs/basketball-visual-review');
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, name)));
const review = read('clip-review.json'),
  sequence = read('sequence.json'),
  checks = read('checks.json'),
  timeline = read('timeline.json');
const catalog = JSON.parse(
    fs.readFileSync(path.join(repo, 'public/assets/players/basketball/catalog.json')),
  ),
  clips = new Map(
    catalog.animations
      .filter((a) => a.rig === 'player')
      .flatMap((a) => a.clips.map((c) => ['basketball/' + a.id + '/player/' + c.clip, c])),
  );
assert.equal(review.selected.length, 8);
const selected = new Set(review.selected.map((r) => r.key));
assert.equal(selected.size, 8);
for (const r of review.selected) {
  assert(clips.has(r.key));
  assert.equal(r.file, clips.get(r.key).file);
  assert.equal(r.clip, clips.get(r.key).clip);
  assert(fs.statSync(path.join(root, r.evidence)).size > 0);
  const meta = read(r.sampleMetadata);
  assert.equal(meta.key, r.key);
  assert.equal(meta.samples.length, 6);
  assert(meta.samples.every((s) => Number.isFinite(s.time)));
}
for (const actor of sequence.actors)
  for (const s of actor.segments) {
    assert(selected.has(s.key));
    assert((s.from || 0) < (s.to ?? clips.get(s.key).duration));
    assert((s.to ?? clips.get(s.key).duration) <= clips.get(s.key).duration + 1e-6);
  }
for (const d of sequence.dribbles)
  assert(Number.isFinite(d.bounce) && d.release < d.bounce && d.bounce < d.catch);
assert(checks.samples >= 300);
for (const k of [
  'minimumBallCenterY',
  'minimumShoeY_A',
  'minimumShoeY_B',
  'maximumBoundaryBallDifferenceM',
  'maximumBoundaryLandmarkDifferenceM',
])
  assert(Number.isFinite(checks[k]));
assert(checks.minimumBallCenterY >= 0.12 - 1e-6);
assert(checks.minimumShoeY_A >= -1e-6 && checks.minimumShoeY_B >= -1e-6);
assert(checks.maximumBoundaryBallDifferenceM < 0.005);
assert(checks.maximumBoundaryLandmarkDifferenceM < 0.005);
assert(checks.dribbleBounces.every((d) => Math.abs(d.ballCenterY - 0.12) < 1e-6));
assert(
  timeline.passRelease < timeline.catchTime &&
    timeline.catchTime < timeline.shotRelease &&
    timeline.shotRelease < timeline.duration,
);
const media = read('media.json');
for (const [name, info] of Object.entries(media)) {
  assert(fs.statSync(path.join(root, name)).size > 1000);
  assert.equal(info.streams[0].codec_name, 'h264');
  assert(Number(info.streams[0].nb_frames) > 100);
  assert(Number(info.format.duration) > 5);
}
const result = {
  passed: true,
  selectedClips: 8,
  sampledSequenceFrames: checks.samples,
  maximumBoundaryBallDifferenceM: checks.maximumBoundaryBallDifferenceM,
  maximumBoundaryLandmarkDifferenceM: checks.maximumBoundaryLandmarkDifferenceM,
  sourceMutationCheck: 'Run the documented git diff check separately',
  scope:
    'Reviewed authored sequence only; source clip references, evidence, timing, floor clearance, position continuity and media metadata.',
};
fs.writeFileSync(path.join(root, 'verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
