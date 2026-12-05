import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { AnimationClip, Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { evaluator, landmarks, makeRig, readGlb, tracksFor } from './asset-motion-inventory.mjs';
import { localTypescript } from './read-project-ts.mjs';
import { compactBasketballAnimationBank } from './compact-basketball-animation-bank.mjs';
import { rimFinishes } from '../lib/dynasty/live/basketball-rim-finishes.mjs';

const directory = new URL('../public/assets/players/basketball/', import.meta.url);
const { basketballClipSources, mirroredBasketballClip } = localTypescript(
  fileURLToPath(
    new URL('../components/dynasty/live/players/basketball-binding.ts', import.meta.url),
  ),
);
const catalog = JSON.parse(readFileSync(new URL('catalog.json', directory), 'utf8'));
const model = readGlb(new URL(catalog.defaultModels.player, directory));
const rig = makeRig(model.doc);
const { points, travel } = landmarks('basketball', 'player', rig);
const metresPerUnit = rig.byName.get('basketball_player_character').scale.y;

// The rest rig faces along Z and the authored animations face along X. At the pelvis the reflection
// uses the clip's plane, and below it each bone keeps its own rest-space axes.
const reflectRest = new Matrix4().makeScale(-1, 1, 1);
const reflectClip = new Matrix4().makeScale(1, 1, -1);
const bases = new Map();
function opposite(name) {
  const swapped = name.replace(
    /(Hips_)([LR])(?=[A-Z])/,
    (_, prefix, side) => prefix + (side === 'L' ? 'R' : 'L'),
  );
  return rig.byName.has(swapped) ? swapped : name;
}
for (const [name, node] of rig.byName) {
  const basis = (bone) =>
    new Matrix4().makeRotationFromQuaternion(bone.getWorldQuaternion(new Quaternion()));
  bases.set(
    name,
    basis(rig.byName.get(opposite(name)))
      .transpose()
      .multiply(reflectRest)
      .multiply(basis(node)),
  );
}

function normalizeTravel(tracks, airborne, preserveTuck) {
  const pelvis = tracks.find(
    ({ node, path }) => node === points.pelvis.name && path === 'translation',
  );
  if (!pelvis) return;
  rig.reset();
  const sample = evaluator(rig, points, travel, tracks);
  const standingAnkleM = 0.125;
  const standingPelvisM = points.pelvis.getWorldPosition(new Vector3()).y;
  const rise = airborne
    ? pelvis.times.map((time) => {
        const pose = sample(time);
        const ankleRise = Math.min(pose.leftFoot.y, pose.rightFoot.y) - standingAnkleM;
        // A tucked foot can lift by a metre without the pelvis following it. Subtract only
        // whole-body flight here; the authored tuck is a pose inside the worker's arc.
        const pelvisRise = pose.pelvis.y - standingPelvisM;
        return Math.max(0, preserveTuck ? Math.min(ankleRise, pelvisRise) : ankleRise);
      })
    : null;
  // The worker applies horizontal travel and jumps. Keep the clip's crouches and leg pose.
  const values = pelvis.values.slice();
  for (let i = 0; i < pelvis.times.length; i++) {
    values[i * 3] = 0;
    if (rise) values[i * 3 + 1] -= rise[i] / metresPerUnit;
    values[i * 3 + 2] = 0;
  }
  pelvis.track.values = values;
}

function reflectTracks(tracks) {
  const translation = new Vector3();
  const quaternion = new Quaternion();
  const matrix = new Matrix4();
  return tracks.map((entry) => {
    const node = opposite(entry.node);
    const bone = rig.byName.get(node);
    const track = entry.track.clone();
    track.name = node + '.' + entry.property;
    const parent =
      bone === points.pelvis ? reflectClip : bases.get(bone.parent.name).clone().transpose();
    const local = bases.get(node);
    const { values } = track;
    if (entry.path === 'translation') {
      for (let i = 0; i < values.length; i += 3)
        translation.fromArray(values, i).applyMatrix4(parent).toArray(values, i);
    } else if (entry.path === 'rotation') {
      for (let i = 0; i < values.length; i += 4) {
        quaternion.fromArray(values, i);
        matrix.makeRotationFromQuaternion(quaternion).premultiply(parent).multiply(local);
        quaternion.setFromRotationMatrix(matrix).normalize().toArray(values, i);
      }
    }
    return { ...entry, node, track };
  });
}

const manifest = {};
const banks = new Map();
const entries = Map.groupBy(
  catalog.animations.filter((bank) => bank.rig === 'player').flatMap((bank) => bank.clips),
  (clip) => clip.clip,
);
function packClip(name, { mirror, airborne }, sourceFile) {
  const clips = [];
  const files = entries.get(name)?.filter((c) => !sourceFile || c.file === sourceFile);
  assert.equal(files?.length, 1, `Expected one player GLB source for ${name}`);
  const path = files[0].file;
  if (!banks.has(path)) banks.set(path, readGlb(new URL(path, directory)));
  const glb = banks.get(path);
  const source = glb.doc.animations.find((clip) => clip.name === name);
  assert(source, `Missing basketball clip ${path}/${name}`);
  const tracks = tracksFor(glb, source);
  for (const { node } of tracks) assert(rig.byName.has(node), `Missing rig node ${node}`);
  normalizeTravel(tracks, airborne, !!sourceFile);
  clips.push(
    new AnimationClip(
      name,
      -1,
      tracks.map(({ track }) => track),
    ).optimize(),
  );
  if (mirror) {
    const mirrored = reflectTracks(tracks);
    clips.push(
      new AnimationClip(
        mirroredBasketballClip(name),
        -1,
        mirrored.map(({ track }) => track),
      ).optimize(),
    );
  }
  return clips;
}

// The standard exporter writes its GLB through an in-memory FileReader.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
async function writeBank(file, clips, compact = false) {
  rig.reset();
  const output = await new GLTFExporter().parseAsync(rig.root, { binary: true, animations: clips });
  const packed = compact
    ? gzipSync(compactBasketballAnimationBank(Buffer.from(output)), { level: 9 })
    : Buffer.from(output);
  writeFileSync(new URL(file, directory), packed);
  return packed.byteLength;
}

if (!process.argv.includes('--finishes-only')) {
  const clips = [];
  for (const [name, options] of basketballClipSources()) {
    clips.push(...packClip(name, options));
    const bank = entries.get(name)[0].file.split('/').at(-1).replace('.glb', '');
    (manifest[bank] ??= []).push(name);
  }
  const size = await writeBank('animations/live-player.glb', clips);
  writeFileSync(new URL('live-clips.json', directory), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Packed ${clips.length} base clips in ${size} bytes`);
}

// Keep complete adjacent takes together where possible. Every accepted source phase is packed
// only once across the optional banks; even a mirrored finish needs no second network request.
const audit = JSON.parse(
  readFileSync(
    new URL('../docs/gameplay-motion-library/basketball-finish-candidates.json', import.meta.url),
  ),
);
const fileForKey = new Map(audit.sourceClips.map((c) => [c.key, c.file]));
const auditedFiles = new Map();
for (const variant of audit.variants) {
  for (const [index, phase] of variant.phases.entries()) {
    const file = fileForKey.get(variant.source.keys[index]);
    assert(file, 'Missing audited GLB for ' + phase.clip);
    assert(
      !auditedFiles.has(phase.clip) || auditedFiles.get(phase.clip) === file,
      'Ambiguous source ' + phase.clip,
    );
    auditedFiles.set(phase.clip, file);
  }
}
const packed = new Set(),
  clipBanks = {};
const folder = 'animations/finishes/';
mkdirSync(new URL(folder, directory), { recursive: true });
let batch = [],
  names = [],
  bytes = 0,
  serial = 0;
async function flush() {
  if (!batch.length) return;
  const file = folder + 'part-' + String(++serial).padStart(3, '0') + '.glb.gz';
  await writeBank(file, batch, true);
  for (const name of names) clipBanks[name] = '/assets/players/basketball/' + file;
  batch = [];
  names = [];
  bytes = 0;
}
for (const finish of rimFinishes) {
  const namesForTake = [...new Set(finish.phases.map((p) => p.clip))].filter(
    (name) => !packed.has(name),
  );
  const clips = namesForTake.flatMap((name) =>
    packClip(name, { mirror: true, airborne: true }, auditedFiles.get(name)),
  );
  const size = clips.reduce(
    (total, c) =>
      total + c.tracks.reduce((n, t) => n + t.times.byteLength + t.values.byteLength, 0),
    0,
  );
  if (bytes + size > 450000) await flush();
  names.push(...namesForTake);
  batch.push(...clips);
  bytes += size;
  for (const name of namesForTake) packed.add(name);
}
await flush();
const filenames = new Set(Object.values(clipBanks).map((path) => path.split('/').at(-1)));
for (const file of readdirSync(new URL(folder, directory))) {
  if (/^part-\d+\.glb(?:\.gz)?$/.test(file) && !filenames.has(file))
    unlinkSync(new URL(folder + file, directory));
}
writeFileSync(new URL('finish-clips.json', directory), JSON.stringify(clipBanks, null, 2) + '\n');
console.log(`Packed ${packed.size} finish phases in ${serial} optional banks`);
