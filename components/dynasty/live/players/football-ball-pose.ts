import {
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  QuadraticBezierCurve3,
  Quaternion,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TICK_HZ } from '../../../../lib/dynasty/live/core';
import type { BallFrame } from '../../../../lib/dynasty/live/football';

const forward = new Vector3(1, 0, 0);
const up = new Vector3(0, 1, 0);
const side = new Vector3(0, 0, 1);
const roll = new Quaternion();
const velocity = new Vector3();
const turn = Math.PI * 2;

/** The ball mesh's long axis is +X. The flight clock makes the pose independently seekable. */
export function footballBallRotation(
  out: Quaternion,
  before: BallFrame,
  now: BallFrame,
  tick: number,
  k: number,
  facing: number,
  onTee = false,
) {
  const same = before.segment === now.segment;
  const ball = same && k < 1 ? before : now;
  const ground = ball.anchor === 'hold-spot' || onTee;
  const spin = ball.spin;
  if (!spin) {
    if (ball.anchor === 'two-hands-chest' || ball.anchor === 'handoff-pocket')
      facing += Math.PI / 2;
    out.setFromAxisAngle(up, -facing);
    if (ground) out.multiply(roll.setFromAxisAngle(side, Math.PI * 0.46));
    return out;
  }

  velocity.set(ball.vx, ball.vy, ball.vz);
  if (same && ball === before) {
    velocity.x += (now.vx - ball.vx) * k;
    velocity.y += (now.vy - ball.vy) * k;
    velocity.z += (now.vz - ball.vz) * k;
  }
  const age = Math.max(0, tick - spin.since) / TICK_HZ;
  if (spin.mode === 'spiral' || spin.mode === 'snap' || spin.mode === 'punt') {
    const rate = spin.mode === 'snap' ? 7 : spin.mode === 'punt' ? -2 : -4;
    if (velocity.lengthSq() > 1e-5) out.setFromUnitVectors(forward, velocity.normalize());
    else out.setFromAxisAngle(up, -facing);
    return out.multiply(roll.setFromAxisAngle(forward, turn * age * rate));
  }

  const pace = Math.hypot(velocity.x, velocity.z);
  const heading = pace > 0.15 ? Math.atan2(velocity.z, velocity.x) : facing;
  out.setFromAxisAngle(up, -heading);
  if (spin.mode === 'pitch') {
    out.multiply(roll.setFromAxisAngle(forward, 0.25));
    return out.multiply(roll.setFromAxisAngle(side, turn * age));
  }
  // Fast off a foot, slower once the ball is loose on the turf.
  const rate = ball.state === 'loose' ? 1.9 : ball.state === 'pass' ? 2.4 : 3.8;
  return out.multiply(roll.setFromAxisAngle(side, Math.PI / 2 - turn * age * rate));
}

/** The laces reveal axial spin on the otherwise rotationally symmetric ball. */
export function footballBallLaces(radius: number, stretch: number) {
  const halfLength = radius * stretch;
  const width = radius * 0.29;
  const surface = (x: number) => radius * Math.sqrt(1 - (x / halfLength) ** 2) + radius * 0.005;
  const stitches = Array.from({ length: 7 }, (_, i) => {
    const x = ((i - 3) * halfLength) / 9;
    return new BoxGeometry(halfLength * 0.04, radius * 0.025, width).translate(x, surface(x), 0);
  });
  const end = halfLength * 0.36;
  const seam = new TubeGeometry(
    new QuadraticBezierCurve3(
      new Vector3(-end, surface(end), 0),
      new Vector3(0, 2 * surface(0) - surface(end), 0),
      new Vector3(end, surface(end), 0),
    ),
    12,
    radius * 0.012,
    5,
    false,
  );
  const parts = [seam, ...stitches];
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return new Mesh(geometry, new MeshStandardMaterial({ color: '#e2d6c5', roughness: 0.86 }));
}
