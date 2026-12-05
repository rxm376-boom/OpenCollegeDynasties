import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AnimationClip, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { makeRig, readGlb, tracksFor } from './asset-motion-inventory.mjs';
import { localTypescript } from './read-project-ts.mjs';

const root = new URL('../public/assets/players/football/', import.meta.url);
const { footballPlayers, footballOfficials, footballRig, footballOfficialRig, footballClipName, footballSteeredTurns } =
  localTypescript(fileURLToPath(new URL(
    '../components/dynasty/live/players/football-binding.ts', import.meta.url,
  )));
const catalog = JSON.parse(readFileSync(new URL(
  '../docs/gameplay-motion-library/football.json', import.meta.url,
)));
const sources = new Map(catalog.entries.map((entry) => [entry.key, entry]));
const check = process.argv.includes('--check');
const reflection = new Matrix4().makeScale(-1, 1, 1);
const up = new Vector3(0, 1, 0);
const rotation = new Quaternion(), yaw = new Quaternion(), offset = new Quaternion();
const euler = new Euler(0, 0, 0, 'YXZ');
const position = new Vector3(), matrix = new Matrix4();

// The standard exporter uses FileReader for its binary container.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

function findOpposite(nodes, name) {
  const opposite = name
    .replace(/(_(?:player|staff)_)([lr])(?=hip|knee|ankle|toe|foot|clavicle|shoulder|elbow|wrist|thumb|index|middle|ring|pinky|bicep|forearm)/, (_, prefix, side) => prefix + (side === 'l' ? 'r' : 'l'))
    .replace(/_([LR])FOOTBALL$/, (_, side) => side === 'L' ? '_RFOOTBALL' : '_LFOOTBALL');
  return nodes.has(opposite) ? opposite : name;
}

function mirrorBases(rig) {
  const basis = (node) => new Matrix4().makeRotationFromQuaternion(node.getWorldQuaternion(new Quaternion()));
  return new Map([...rig.byName].map(([name, node]) => [
    name, basis(rig.byName.get(findOpposite(rig.byName, name))).transpose().multiply(reflection).multiply(basis(node)),
  ]));
}

function reflectTracks(tracks, rig, bases) {
  return tracks.map(({ node, property, track }) => {
    const name = findOpposite(rig.byName, node);
    const parent = bases.get(rig.byName.get(name).parent.name).clone().transpose();
    const out = track.clone();
    out.name = name + '.' + property;
    const { values } = out;
    if (property === 'position') {
      for (let i = 0; i < values.length; i += 3)
        position.fromArray(values, i).applyMatrix4(parent).toArray(values, i);
    } else if (property === 'quaternion') {
      for (let i = 0; i < values.length; i += 4) {
        rotation.fromArray(values, i);
        matrix.makeRotationFromQuaternion(rotation).premultiply(parent).multiply(bases.get(node));
        rotation.setFromRotationMatrix(matrix).normalize().toArray(values, i);
      }
    }
    return out;
  });
}

function trim(track, from, to) {
  const curve = track.createInterpolant();
  const times = from === to ? [from] : [
    from, ...track.times.filter((time) => time > from && time < to), to,
  ];
  return new track.constructor(
    track.name, times, times.flatMap((time) => Array.from(curve.evaluate(time))), track.getInterpolation(),
  );
}

function normalize(tracks, motion, min, steered) {
  const move = tracks.find(({ node, property }) => node === motion && property === 'position');
  if (move) {
    for (let i = 0; i < move.track.values.length; i += 3) {
      move.track.values[i] = 0;
      move.track.values[i + 2] = 0;
    }
  }
  const turn = tracks.find(({ node, property }) => node === motion && property === 'quaternion');
  if (turn) {
    const sample = turn.track.createInterpolant().evaluate(min);
    euler.setFromQuaternion(rotation.fromArray(sample));
    offset.setFromAxisAngle(up, -euler.y);
    for (let i = 0; i < turn.track.values.length; i += 4) {
      if (steered) {
        // The worker's facing already contains the route turn. Keep the source
        // pitch and roll without adding the same heading change a second time.
        euler.setFromQuaternion(rotation.fromArray(turn.track.values, i));
        offset.setFromAxisAngle(up, -euler.y);
      }
      yaw.fromArray(turn.track.values, i).premultiply(offset).normalize().toArray(turn.track.values, i);
    }
  }
}

async function pack(set, config) {
  const model = config.model.split('/football/')[1];
  const file = config.clips.split('/football/')[1];
  const rig = makeRig(readGlb(new URL(model, root)).doc);
  const motion = config.prefix + 'motion';
  const bases = mirrorBases(rig);
  const banks = new Map();
  const clips = [];
  for (const [move, def] of Object.entries(set.moves)) {
    const binding = set.binding.moves[move];
    assert(binding?.clips.length, `Missing binding for ${move}`);
    for (const name of binding.clips) {
      const phases = set.phases.get(name);
      assert.equal(phases?.at(-1)?.end, def.ticks, `Wrong duration for ${name}`);
      let previous = 0;
      for (const phase of phases) {
        assert(phase.end > previous && phase.from >= 0 && (phase.to ?? 0) >= 0,
          `Invalid phase for ${name} at tick ${previous}`);
        previous = phase.end;
      }
    }
  }
  for (const [key, { mirror, min, max }] of set.sources) {
    const entry = sources.get(key);
    assert(entry, `No catalog source for ${key}`);
    if (!banks.has(entry.file)) banks.set(entry.file, readGlb(new URL(entry.file, root)));
    const bank = banks.get(entry.file);
    const source = bank.doc.animations.find(({ name }) => name === entry.clip);
    assert(source, `No clip for ${key} in ${entry.file}`);
    const all = tracksFor(bank, source);
    const duration = Math.max(...all.map(({ track }) => track.times.at(-1)));
    assert(min <= duration + 0.001, `${key} starts at ${min}s but is only ${duration}s`);
    assert(max === undefined || max <= duration + 0.002,
      `${key} requests ${max}s but is only ${duration}s`);
    const end = Math.min(duration, max ?? duration);
    const tracks = all.map((item) => {
      assert(rig.byName.has(item.node), `No ${item.node} in ${model}`);
      return { ...item, track: trim(item.track, Math.min(min, end), end) };
    });
    normalize(tracks, motion, min, footballSteeredTurns.has(key));
    clips.push(new AnimationClip(
      footballClipName(key, false), -1, tracks.map(({ track }) => track),
    ).optimize());
    if (mirror) clips.push(new AnimationClip(
      footballClipName(key, true), -1, reflectTracks(tracks, rig, bases),
    ).optimize());
  }
  const packed = await new GLTFExporter().parseAsync(rig.root, { binary: true, animations: clips });
  const dest = new URL(file, root);
  const bytes = Buffer.from(packed);
  if (check) {
    assert(readFileSync(dest).equals(bytes), `Rebuild the football animation pack at ${file}`);
  } else {
    writeFileSync(dest, bytes);
  }
  console.log(`${check ? 'Checked' : 'Packed'} ${clips.length} clips in ${bytes.length} bytes for ${file}`);
}

await pack(footballPlayers, footballRig);
await pack(footballOfficials, footballOfficialRig);
