import assert from 'node:assert/strict';
import {
  AnimationClip,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { evaluator, heading } from '../asset-motion-inventory.mjs';
import { openSport } from '../review-natural-motion-playback.mjs';

const prefix = 'football_player_';
const point = (node) => node.getWorldPosition(new Vector3());
const round = (v) => Number(v.toFixed(4));
const smooth = (t) => t * t * (3 - 2 * t);

function orient(node, world) {
  const local = node.parent.getWorldQuaternion(new Quaternion()).invert().multiply(world);
  node.quaternion.copy(local.normalize());
  node.updateWorldMatrix(false, true);
}

function aim(node, next, target) {
  const start = point(node);
  const now = point(next).sub(start).normalize();
  const wanted = target.clone().sub(start).normalize();
  orient(
    node,
    new Quaternion()
      .setFromUnitVectors(now, wanted)
      .multiply(node.getWorldQuaternion(new Quaternion())),
  );
}

function fit(chain, end, pole) {
  const [first, bend, last] = chain;
  const base = point(first);
  const upper = base.distanceTo(point(bend));
  const lower = point(bend).distanceTo(point(last));
  const direction = end.clone().sub(base);
  const reach = Math.min(direction.length(), upper + lower - 0.0008);
  direction.normalize();
  const plane = pole.clone().sub(base);
  plane.addScaledVector(direction, -plane.dot(direction)).normalize();
  const projection = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const distance = Math.sqrt(Math.max(0, upper * upper - projection * projection));
  const knee = base.clone().addScaledVector(direction, projection).addScaledVector(plane, distance);
  aim(first, bend, knee);
  aim(bend, last, base.addScaledVector(direction, reach));
}

export async function footballBenchBank() {
  const assets = openSport('football');
  const rig = assets.model('player');
  const source = assets.clip('football/body-13/player/sequence_0014');
  const pose = evaluator(rig, rig.points, rig.points.pelvis, source.tracks)(0);
  const nodes = [...rig.byName.values()].filter(
    (node) => node.name && !node.name.startsWith(prefix + 'part_'),
  );
  const joint = (name) => rig.byName.get(prefix + name);
  const pelvis = joint('main');
  const chain = (names) => names.map(joint);
  const legs = ['l', 'r'].map((side) => chain(['hip', 'knee', 'ankle'].map((name) => side + name)));
  const arms = ['l', 'r'].map((side) =>
    chain(['shoulder', 'elbow', 'wrist'].map((name) => side + name)),
  );
  const stable = nodes.map((node) => ({
    node,
    position: node.position.clone(),
    quaternion: node.quaternion.clone(),
    scale: node.scale.clone(),
  }));
  const rawYaw = heading(pose);
  const direction = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rawYaw);
  const offset = (x, y, z) => new Vector3(x, y, z).applyQuaternion(direction);
  const start = point(pelvis);
  const feet = legs.map(([, , ankle]) => ({
    position: point(ankle),
    rotation: ankle.getWorldQuaternion(new Quaternion()),
  }));
  const ground = Math.min(rig.foot('left').y, rig.foot('right').y);
  const toe = ['left', 'right'].map((side) => rig.foot(side));
  const duration = 1.13;
  const count = 35;
  const frames = [];
  let maximumFootDrift = 0;
  let sitPelvis;
  for (let i = 0; i < count; i++) {
    const phase = i / (count - 1);
    const blend = smooth(phase);
    for (const { node, position, quaternion, scale } of stable) {
      node.position.copy(position);
      node.quaternion.copy(quaternion);
      node.scale.copy(scale);
    }
    rig.root.updateMatrixWorld(true);
    const shift = offset(0, -0.555 * blend, 0.385 * blend);
    const into = start.clone().add(shift);
    pelvis.position.copy(pelvis.parent.worldToLocal(into));
    rig.root.updateMatrixWorld(true);
    for (const [j, leg] of legs.entries()) {
      const [hip, , ankle] = leg;
      const forward = point(hip).add(offset(j ? 0.14 : -0.14, -0.17, -0.53));
      fit(leg, feet[j].position, forward);
      orient(ankle, feet[j].rotation);
    }
    if (i > 0) {
      for (const [j, arm] of arms.entries()) {
        const hand = point(arm[2]).lerp(
          point(legs[j][1]).add(offset(j ? 0.062 : -0.062, 0.065, -0.025)),
          blend,
        );
        fit(arm, hand, point(arm[0]).add(offset(j ? 0.33 : -0.33, -0.45, 0.01)));
      }
    }
    for (const [j, side] of ['left', 'right'].entries()) {
      maximumFootDrift = Math.max(maximumFootDrift, rig.foot(side).distanceTo(toe[j]));
    }
    sitPelvis = point(pelvis);
    frames.push(
      stable.map(({ node }) => ({
        position: node.position.toArray(),
        quaternion: node.quaternion.toArray(),
        scale: node.scale.toArray(),
      })),
    );
  }
  assert(
    maximumFootDrift < 0.025,
    'Bench motion moves a planted boot by ' + maximumFootDrift + ' m',
  );
  const animated = new Set([pelvis, ...legs.flat(), ...arms.flat()]);
  const animation = (name, sequence) => {
    const time = sequence.map((_, i) => (duration * i) / (sequence.length - 1));
    const tracks = stable.flatMap(({ node }, i) => {
      const clock = animated.has(node) ? time : [0];
      const values = animated.has(node) ? sequence.map((f) => f[i]) : [sequence[0][i]];
      return [
        new VectorKeyframeTrack(
          node.name + '.position',
          node === pelvis ? clock : [0],
          node === pelvis ? values.flatMap((v) => v.position) : values[0].position,
        ),
        new QuaternionKeyframeTrack(
          node.name + '.quaternion',
          clock,
          values.flatMap((v) => v.quaternion),
        ),
        new VectorKeyframeTrack(node.name + '.scale', [0], values[0].scale),
      ];
    });
    return new AnimationClip(name, duration, tracks);
  };
  // Retain the animated skeleton nodes in the bank.
  for (const node of rig.nodes) if (node.name.startsWith(prefix + 'part_')) node.removeFromParent();
  const animations = [
    animation('bench-sit', frames),
    animation('bench-rise', [...frames].reverse()),
  ];
  // GLTFExporter uses FileReader to assemble the standard GLB buffer.
  globalThis.FileReader ??= class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      this.onloadend();
    }
  };
  const data = Buffer.from(
    await new GLTFExporter().parseAsync(rig.root, { binary: true, animations }),
  );
  rig.reset();
  return {
    data,
    duration,
    placement: {
      seatHeightM: round(sitPelvis.y - ground - 0.119),
      pelvisTravelInEntryFacingFrameM: [0, -0.555, 0.385],
      maximumBootDriftM: round(maximumFootDrift),
      feetAtSeatM: toe.map((p) =>
        p
          .clone()
          .sub(start)
          .applyQuaternion(direction.clone().invert())
          .setY(p.y - ground)
          .toArray()
          .map(round),
      ),
    },
  };
}
