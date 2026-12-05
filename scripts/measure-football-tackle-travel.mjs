import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Euler, Quaternion, Vector3 } from 'three';
import { evaluator, landmarks, makeRig, readGlb, tracksFor } from './asset-motion-inventory.mjs';
import { localTypescript } from './read-project-ts.mjs';

const files = new URL('../components/dynasty/live/players/', import.meta.url);
const base = new URL('../public/assets/players/football/', import.meta.url);
const { footballClipName, footballPlayers, footballRig, footballTackleLeads } = localTypescript(
  fileURLToPath(new URL('football-binding.ts', files)),
);
const catalog = JSON.parse(
  readFileSync(new URL('../docs/gameplay-motion-library/football.json', import.meta.url)),
);
const sources = new Map(catalog.entries.map((entry) => [entry.key, entry]));
const banks = new Map();
const up = new Vector3(0, 1, 0);
const rotation = new Quaternion();
const euler = new Euler(0, 0, 0, 'YXZ');
const motion = `${footballRig.prefix}motion`;
const round = (n) => Number(n.toFixed(4));
const rig = makeRig(readGlb(new URL(`../public${footballRig.model}`, import.meta.url)).doc);
const packed = readGlb(new URL(`../public${footballRig.clips}`, import.meta.url));
const marks = landmarks('football', 'player', rig);
const weights = {
  pelvis: 2, head: 2, leftFoot: 1.5, rightFoot: 1.5, leftKnee: 1.2, rightKnee: 1.2,
  leftShoulder: 1.5, rightShoulder: 1.5, leftElbow: 0.8, rightElbow: 0.8,
  leftHand: 0.8, rightHand: 0.8,
};

function pose(phase, time, mirror) {
  const key = footballClipName(phase.source, mirror);
  const clip = packed.doc.animations.find(({ name }) => name === key);
  assert(clip, `Missing packed clip ${key}`);
  rig.reset();
  return evaluator(rig, marks.points, marks.travel, tracksFor(packed, clip))(time);
}

const rises = footballPlayers.binding.moves['get-up'].clips.flatMap((clip) => {
  const [phase] = footballPlayers.phases.get(clip);
  return [false, true].map((mirror) => ({ clip, mirror, start: pose(phase, phase.from, mirror) }));
});

function fitRecovery(landing) {
  let least = Infinity;
  let best;
  const turned = new Vector3();
  for (const { clip, mirror, start } of rises) {
    let dot = 0;
    let cross = 0;
    for (const [joint, weight] of Object.entries(weights)) {
      const a = landing[joint];
      const b = start[joint];
      dot += weight * (a.x * b.x + a.z * b.z);
      cross += weight * (a.x * b.z - a.z * b.x);
    }
    const yaw = Math.atan2(cross, dot);
    const gap = Object.entries(weights).reduce(
      (sum, [joint, weight]) =>
        sum + weight * landing[joint].distanceToSquared(turned.copy(start[joint]).applyAxisAngle(up, yaw)),
      0,
    );
    if (gap < least) {
      least = gap;
      best = { clip, mirror, yaw: round(yaw) };
    }
  }
  return best;
}

const travel = {};
for (const move of [...Object.keys(footballTackleLeads), ...Object.values(footballTackleLeads)]) {
  for (const take of footballPlayers.binding.moves[move].clips) {
    const [before, after] = footballPlayers.phases.get(take);
    assert.equal(before.source, after.source, `${take} uses one authored fall`);
    const entry = sources.get(after.source);
    if (!banks.has(entry.file)) banks.set(entry.file, readGlb(new URL(entry.file, base)));
    const bank = banks.get(entry.file);
    const clip = bank.doc.animations.find(({ name }) => name === entry.clip);
    // The recovered timeline uses event 14, operand 2 to release the paired hold.
    const release = clip.extras?.events?.find(({ kind, operands }) => kind === 14 && operands[0] === 2);
    assert(Number.isFinite(release?.time), `Missing authored pair release for ${take}`);
    const tracks = tracksFor(bank, clip);
    const root = tracks.find(({ node, property }) => node === motion && property === 'position');
    const facing = tracks.find(({ node, property }) => node === motion && property === 'quaternion');
    assert(root && facing, `Missing source root for ${take}`);
    const sample = root.track.createInterpolant();
    const contact = new Vector3().fromArray(sample.evaluate(after.from));
    const atStart = facing.track
      .createInterpolant()
      .evaluate(footballPlayers.sources.get(after.source).min);
    // Apply the same start-yaw normalization as the live pack. The authored rig
    // faces +Z. In field coordinates +Z is forward and -X is to the right.
    const yaw = euler.setFromQuaternion(rotation.fromArray(atStart)).y;
    const displacement = new Vector3();
    travel[take] = {
      release: round((release.time - after.from) / (after.to - after.from)),
      ...(take !== 'tackle-wrap' && take !== 'tackle-shove' && take !== 'shoved-out'
        ? { recovery: fitRecovery(pose(after, after.to, false)) }
        : {}),
      path: Array.from({ length: 9 }, (_, i) => {
        const seconds = after.from + ((after.to - after.from) * i) / 8;
        displacement.fromArray(sample.evaluate(seconds)).sub(contact).applyAxisAngle(up, -yaw);
        return [round(displacement.z), round(-displacement.x)];
      }),
    };
  }
}

const file = new URL('football-tackle-travel.json', files);
const data = JSON.stringify(travel, null, 2) + '\n';
if (process.argv.includes('--check')) assert.equal(readFileSync(file, 'utf8'), data);
else writeFileSync(file, data);
