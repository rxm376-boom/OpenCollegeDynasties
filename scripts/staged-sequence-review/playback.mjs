import { Group, Vector3 } from 'three';

const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (t) => t * t * (3 - 2 * t);
const blendPoint = (a, b, t) => a + (b - a) * t;
const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

function segmentAt(segments, time) {
  let low = 0;
  let high = segments.length;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (segments[mid].clock <= time) low = mid;
    else high = mid;
  }
  return low;
}

function clipClock(segment, elapsed) {
  const [from, to] = segment.clipSeconds;
  const window = to - from;
  if (window < 0.000001) return from;
  if (segment.loop) return from + ((elapsed * (segment.rate ?? 1)) % window);
  if (segment.motion !== 'hold') {
    const progress = clamp(elapsed / segment.seconds);
    return blendPoint(from, to, segment.reverse ? 1 - progress : progress);
  }
  return Math.min(to, from + elapsed * (segment.rate ?? 1));
}

export function makeSequenceActor(sport, definition, model, clipFor) {
  const wrapper = new Group();
  wrapper.add(model);
  const hips = model.getObjectByName(
    sport === 'football' ? 'football_player_main' : 'basketball_player_Hips_Hips',
  );
  if (!hips) throw new Error('Missing pelvis for ' + definition.id);
  const names = new Set(
    definition.segments.flatMap((segment) =>
      clipFor(segment).tracks.map((track) => track.name.slice(0, track.name.lastIndexOf('.'))),
    ),
  );
  const bones = [...names].map((name) => model.getObjectByName(name));
  const unbound = [...names].filter((_, i) => !bones[i]);
  if (unbound.length)
    throw new Error('Unbound track in ' + definition.id + ': ' + unbound.join(', '));
  const bind = bones.map((bone) => [
    bone.position.clone(),
    bone.quaternion.clone(),
    bone.scale.clone(),
  ]);
  const clips = new Map();
  const getPoint = () => hips.getWorldPosition(new Vector3());
  function sample(segment, time) {
    const clip = clipFor(segment);
    if (!clips.has(clip)) {
      clips.set(
        clip,
        clip.tracks.map((track) => {
          const dot = track.name.lastIndexOf('.');
          const node = model.getObjectByName(track.name.slice(0, dot));
          return { property: node[track.name.slice(dot + 1)], curve: track.createInterpolant() };
        }),
      );
    }
    bones.forEach((bone, i) => {
      const [position, rotation, scale] = bind[i];
      bone.position.copy(position);
      bone.quaternion.copy(rotation);
      bone.scale.copy(scale);
    });
    for (const { property, curve } of clips.get(clip)) property.fromArray(curve.evaluate(time));
    model.updateMatrixWorld(true);
  }
  const snapshots = definition.segments.map((segment) => {
    sample(segment, clipClock(segment, segment.seconds));
    return {
      yaw: segment.facingTo - segment.sourceFacing,
      pose: bones.map((bone) => [
        bone.position.clone(),
        bone.quaternion.clone(),
        bone.scale.clone(),
      ]),
    };
  });
  function setTime(time) {
    const index = segmentAt(definition.segments, time);
    const segment = definition.segments[index];
    const elapsed = Math.max(0, Math.min(segment.seconds, time - segment.clock));
    const progress = clamp(elapsed / segment.seconds);
    wrapper.position.set(0, 0, 0);
    wrapper.rotation.y = 0;
    wrapper.updateMatrixWorld(true);
    sample(segment, clipClock(segment, elapsed));
    const hip = getPoint();
    const turnFraction =
      segment.motion === 'native' ? 1 : smooth(clamp(elapsed / Math.min(0.4, segment.seconds)));
    const targetYaw = blendPoint(segment.facingFrom, segment.facingTo, turnFraction);
    let yaw = targetYaw - segment.sourceFacing;
    let x;
    let z;
    if (segment.motion === 'native') {
      const [u, v] = segment.sourcePelvisXZ;
      const dx = hip.x - u;
      const dz = hip.z - v;
      x = segment.fromXZ[0] + Math.cos(yaw) * dx + Math.sin(yaw) * dz;
      z = segment.fromXZ[1] + Math.cos(yaw) * dz - Math.sin(yaw) * dx;
    } else {
      x = blendPoint(segment.fromXZ[0], segment.toXZ[0], progress);
      z = blendPoint(segment.fromXZ[1], segment.toXZ[1], progress);
    }
    if (index > 0 && elapsed < segment.blendSeconds) {
      const previous = snapshots[index - 1];
      const fraction = smooth(clamp(elapsed / segment.blendSeconds));
      yaw = previous.yaw + angleDelta(previous.yaw, yaw) * fraction;
      bones.forEach((bone, i) => {
        const [position, rotation, scale] = previous.pose[i];
        bone.position.lerp(position, 1 - fraction);
        bone.quaternion.slerp(rotation, 1 - fraction);
        bone.scale.lerp(scale, 1 - fraction);
      });
    }
    wrapper.rotation.y = yaw;
    wrapper.position.y = -definition.floorM;
    wrapper.updateMatrixWorld(true);
    const wrapped = getPoint();
    wrapper.position.x += x - wrapped.x;
    wrapper.position.z += z - wrapped.z;
    wrapper.updateMatrixWorld(true);
    return { cue: segment.cue, position: getPoint(), index };
  }
  return { wrapper, setTime };
}

export function cameraAt(shots, time) {
  const right = shots.findIndex((shot) => shot.seconds > time);
  const first = shots[right < 0 ? shots.length - 1 : Math.max(0, right - 1)];
  const next = shots[right] ?? first;
  const portion =
    next === first || next.cut ? 0 : clamp((time - first.seconds) / (next.seconds - first.seconds));
  const blend = (a, b) => a.map((value, i) => blendPoint(value, b[i], portion));
  return {
    position: blend(first.position, next.position),
    lookAt: blend(first.lookAt, next.lookAt),
    fov: blendPoint(first.fov, next.fov, portion),
  };
}
