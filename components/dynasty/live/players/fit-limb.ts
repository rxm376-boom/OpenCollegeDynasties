import * as THREE from 'three';
import { twoBone } from '../../../../lib/dynasty/live/clips';

export type Chain = [root: THREE.Object3D, middle: THREE.Object3D, end: THREE.Object3D];
export type GripChain = [...Chain, ball: THREE.Object3D];

type ElbowRoll = { authored: THREE.Vector3; fitted: THREE.Vector3; weight: number };

function aimJoint(
  bone: THREE.Object3D,
  tip: THREE.Object3D,
  target: [number, number, number],
  roll?: ElbowRoll,
) {
  const origin = bone.getWorldPosition(new THREE.Vector3());
  const from = tip.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
  const to = new THREE.Vector3().fromArray(target).sub(origin).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(from, to);
  const world = turn.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  if (roll) {
    const normal = roll.authored.clone().applyQuaternion(world);
    const angle = Math.atan2(
      to.dot(new THREE.Vector3().crossVectors(normal, roll.fitted)),
      normal.dot(roll.fitted),
    );
    world.premultiply(new THREE.Quaternion().setFromAxisAngle(to, angle * roll.weight));
  }
  const local = bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world);
  bone.quaternion.copy(local);
  bone.updateWorldMatrix(false, true);
}

export function fitLimb(
  chain: Chain | GripChain,
  target: THREE.Vector3,
  weight: number,
  maxOffset: number,
  preserve: (bone: THREE.Object3D) => void,
  arm?: {
    pole: THREE.Vector3;
    rotation: number;
    minimumElbowAngle?: number;
    alignElbow?: boolean;
  },
) {
  const [upper, lower, tip] = chain;
  const a = upper.getWorldPosition(new THREE.Vector3());
  const b = lower.getWorldPosition(new THREE.Vector3());
  const c = tip.getWorldPosition(new THREE.Vector3());
  const gap = c.distanceTo(target);
  if (gap < 1e-6 || weight < 1e-5) return;
  const goal = c.clone().lerp(target, weight * Math.min(1, maxOffset / gap));
  if (arm?.minimumElbowAngle) {
    const upperLength = a.distanceTo(b);
    const lowerLength = b.distanceTo(c);
    const bendLimit = Math.sqrt(
      upperLength ** 2 +
        lowerLength ** 2 -
        2 * upperLength * lowerLength * Math.cos(arm.minimumElbowAngle),
    );
    // Leave tightly tucked clips alone. The correction may only open that bend.
    const minimum = Math.min(a.distanceTo(c), bendLimit);
    const reach = goal.clone().sub(a);
    if (reach.lengthSq() < minimum ** 2) {
      if (reach.lengthSq() < 1e-8) reach.copy(c).sub(a);
      goal.copy(a).add(reach.setLength(minimum));
    }
  }
  let pole = arm?.pole ?? b;
  if (arm?.alignElbow) {
    // Carry the authored elbow around with the reach. Mixing in the guide can
    // steer the elbow, but cannot flip it to the far side of the same reach.
    const from = c.clone().sub(a).normalize();
    const to = goal.clone().sub(a).normalize();
    const elbowSide = b.clone().sub(a).projectOnPlane(from);
    const guideSide = pole.clone().sub(a).projectOnPlane(to).normalize();
    if (elbowSide.lengthSq() > 1e-8) {
      elbowSide.normalize().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(from, to));
      pole = a.clone().add(elbowSide.lerp(guideSide, 0.32 * weight));
    }
  }
  const { mid, end } = twoBone(
    a.toArray(),
    b.toArray(),
    c.toArray(),
    goal.toArray(),
    pole.toArray(),
  );
  let upperRoll: ElbowRoll | undefined;
  let lowerRoll: ElbowRoll | undefined;
  if (arm?.alignElbow) {
    // Keep the skin's roll relative to the elbow hinge when the reach moves its bend plane.
    const authored = b.clone().sub(a).normalize().cross(c.clone().sub(b).normalize());
    const fittedElbow = new THREE.Vector3().fromArray(mid);
    const fitted = fittedElbow
      .clone()
      .sub(a)
      .normalize()
      .cross(new THREE.Vector3().fromArray(end).sub(fittedElbow).normalize());
    // The bend plane becomes ambiguous as the arm straightens.
    const rollWeight = THREE.MathUtils.smoothstep(
      Math.min(authored.length(), fitted.length()),
      0.08,
      0.45,
    );
    if (rollWeight > 0) {
      authored.normalize();
      fitted.normalize();
      const roll = (joint: THREE.Object3D) => ({
        authored: authored
          .clone()
          .applyQuaternion(joint.getWorldQuaternion(new THREE.Quaternion()).invert()),
        fitted,
        weight: rollWeight,
      });
      upperRoll = roll(upper);
      lowerRoll = roll(lower);
    }
  }
  const keep = tip.getWorldQuaternion(new THREE.Quaternion());
  preserve(upper);
  preserve(lower);
  preserve(tip);
  aimJoint(upper, lower, mid, upperRoll);
  aimJoint(lower, tip, end, lowerRoll);
  const local = tip.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(keep);
  tip.quaternion.slerp(local, arm?.rotation ?? 1);
  tip.updateWorldMatrix(false, true);
}
