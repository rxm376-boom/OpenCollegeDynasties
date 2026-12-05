import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { clipTime, motionOf, localVelocity } from '../../../../lib/dynasty/live/clips';
import { TICK_HZ, type OfficialFrame } from '../../../../lib/dynasty/live/core';
import {
  COURT,
  FREE_THROW_FEED_GRIP,
  FREE_THROW_FEED_RELEASE,
  INBOUND_HANDOVER_TICKS,
  OFFICIAL_MOVES,
  OFFICIAL_PICKUP,
  OFFICIAL_WALK_SPEED,
  type OfficialDelivery,
} from '../../../../lib/dynasty/live/hoops';
import { smooth } from '../../../../lib/dynasty/live/pose-history';
import { framePoseLayers } from '../../../../lib/dynasty/live/pose-layers';
import { TIP_WINDUP, tipBallAt, type CourtOfficialMove } from '../basketball-tip';
import {
  officialPhases,
  officialPickup,
  officialRenderMoves,
  officialRig,
  officialWalk,
  type OfficialPhase,
} from './basketball-official-binding';
import { fitLimb, type GripChain } from './fit-limb';
import { FramePoseMixer, modelBounds, type PoseSample } from './frame-pose-mixer';
import type { OfficialRenderer } from './renderer';
import {
  basketballSkinningInfluences,
  limitModelSkinning,
  safeSkinningInfluences,
} from './skinning-influences';

const mix = THREE.MathUtils.lerp;
const limit = (x: number) => THREE.MathUtils.clamp(x, 0, 1);
const phaseOf = (move: string) => officialPhases[move as CourtOfficialMove];
const definitions: Readonly<Record<string, (typeof officialRenderMoves)[CourtOfficialMove]>> =
  officialRenderMoves;
const lerpAngle = (a: number, b: number, k: number) =>
  a + k * Math.atan2(Math.sin(b - a), Math.cos(b - a));
const runMove = OFFICIAL_MOVES['ref-run'];
const OFFICIAL_LOAD_TIMEOUT = 12_000;
const legTrack = (track: THREE.KeyframeTrack) =>
  /^basketball_staff_Hips_(?:[LR](?:Leg|Shin|Foot|Toe|Shorts)|Hips\.position$)/.test(track.name);

type CrewPhase = Pick<OfficialPhase, 'left' | 'right'>;
type CrewPosition = Pick<OfficialFrame<string>, 'x' | 'z' | 'facing'>;
type CourtPoint = Pick<CrewPosition, 'x' | 'z'>;
type CrewSignal = Pick<OfficialFrame<string>, 'move' | 'cursor' | 'aim'>;
type VisibleOfficial = CrewPosition & { signal?: CrewSignal };
const gap = (a: CourtPoint, b: CourtPoint) => Math.hypot(b.x - a.x, b.z - a.z);

function restartCorners(a: CourtPoint, b: CourtPoint): CourtPoint[] {
  const edge = ({ x, z }: CourtPoint) =>
    Math.abs(z) > COURT.h / 2 ? 'side' : Math.abs(x) > COURT.w / 2 ? 'end' : null;
  const from = edge(a);
  const to = edge(b);
  if (!from || !to) return [];
  if (from !== to) return [from === 'side' ? { x: b.x, z: a.z } : { x: a.x, z: b.z }];
  if (from === 'side' && a.z * b.z < 0) {
    const x = (Math.sign(a.x + b.x) || 1) * (COURT.w / 2 + 0.5);
    return [
      { x, z: a.z },
      { x, z: b.z },
    ];
  }
  if (from === 'end' && a.x * b.x < 0) {
    const z = (Math.sign(a.z + b.z) || 1) * (COURT.h / 2 + 0.5);
    return [
      { x: a.x, z },
      { x: b.x, z },
    ];
  }
  return [];
}

function pathLength(points: readonly CourtPoint[]) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += gap(points[i - 1], points[i]);
  return length;
}

function travelPoint(points: readonly CourtPoint[], distance: number) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = gap(a, b);
    if (distance <= length || i === points.length - 1) {
      const k = limit(distance / (length || 1));
      return { x: mix(a.x, b.x, k), z: mix(a.z, b.z, k) };
    }
    distance -= length;
  }
  return points[0];
}

const crewOrders = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
] as const;
const sides = ['left', 'right'] as const;

function handBasis(fingers: THREE.Vector3, palm: THREE.Vector3) {
  const across = new THREE.Vector3().crossVectors(fingers, palm).normalize();
  const normal = new THREE.Vector3().crossVectors(across, fingers);
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(fingers, normal, across),
  );
}

class CourtOfficial {
  readonly root = new THREE.Group();
  private readonly model: THREE.Object3D;
  private readonly animation: FramePoseMixer;
  private readonly hands: Record<'l' | 'r', Map<string, THREE.Object3D>> = {
    l: new Map(),
    r: new Map(),
  };

  private readonly arms: { chain: GripChain; bind: THREE.Quaternion }[];
  private readonly adjusted = new Map<THREE.Object3D, THREE.Quaternion>();

  constructor(source: THREE.Object3D, floor: number, scale: number) {
    this.model = clone(source);
    this.model.position.y = floor;
    this.root.name = 'basketball-official';
    this.root.scale.setScalar(scale);
    this.root.add(this.model);
    this.root.visible = false;
    this.animation = new FramePoseMixer(this.model);
    this.arms = sides.map((side) => {
      const initial = side === 'left' ? 'L' : 'R';
      const chain = ['Arm', 'Forearm', 'Hand', 'HandBallSnap'].map((part) => {
        const bone = this.model.getObjectByName(officialRig.prefix + 'Hips_' + initial + part);
        if (!bone) throw new Error(`Missing ${side} ${part} on the basketball official rig`);
        return bone;
      }) as GripChain;
      const sign = side === 'left' ? 1 : -1;
      const bind = handBasis(
        new THREE.Vector3(sign * 0.943, -0.145, 0.298).normalize(),
        new THREE.Vector3(sign * 0.1, -0.88, -0.42),
      )
        .invert()
        .multiply(chain[2].getWorldQuaternion(new THREE.Quaternion()));
      return { chain, bind };
    });
    this.model.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) node.frustumCulled = false;
    });
    for (const side of ['l', 'r'] as const) {
      for (const shape of ['hifiveShape', 'fistShape', 'threeSignalShape', 'thumbSignalShape']) {
        const node = this.model.getObjectByName(officialRig.prefix + side + shape);
        if (!node) throw new Error(`Missing ${side} ${shape} on the basketball official rig`);
        this.hands[side].set(shape, node);
      }
    }
  }

  pose(samples: readonly PoseSample[], hands: CrewPhase) {
    for (const [bone, rotation] of this.adjusted) bone.quaternion.copy(rotation);
    this.adjusted.clear();
    this.animation.pose(samples);
    for (const side of ['l', 'r'] as const) {
      const selected = (side === 'l' ? hands.left : hands.right) ?? 'hifiveShape';
      for (const [name, node] of this.hands[side]) node.visible = name === selected;
    }
  }

  tip(cursor: number, weight: number) {
    const finish = limit((cursor - TIP_WINDUP) / 15);
    if (finish >= 1 || weight <= 0) return;
    const lift = Math.max(0, (cursor - 9) / (TIP_WINDUP - 9));
    const point = new THREE.Vector3(...tipBallAt(Math.min(cursor, TIP_WINDUP)));
    point.y += finish * 0.13;
    for (const [i, { chain, bind }] of this.arms.entries()) {
      const [shoulder] = chain;
      const sign = i === 0 ? 1 : -1;
      const guide = new THREE.Vector3(-0.16, -0.38, -sign * 0.26)
        .applyQuaternion(this.root.quaternion)
        .add(shoulder.getWorldPosition(new THREE.Vector3()));
      const fingers = new THREE.Vector3(0, 0.25 + 0.7 * lift, 1 - 0.55 * lift).normalize();
      const palm = new THREE.Vector3(-sign, 0.55 + 0.35 * lift, -0.15);
      const force = weight * (1 - finish * finish * (3 - 2 * finish));
      this.fitGrip(chain, point, handBasis(fingers, palm).multiply(bind), guide, force);
    }
  }

  feed(point: THREE.Vector3, age: number, handover: boolean) {
    const release = handover ? INBOUND_HANDOVER_TICKS : FREE_THROW_FEED_RELEASE;
    const follow = Math.max(0, age - release);
    const force = 1 - smooth(follow / 14);
    if (force <= 0) return;
    const contact = follow > 0 && !handover
      ? this.root.localToWorld(new THREE.Vector3(...FREE_THROW_FEED_GRIP.release))
      : point;
    for (const [i, { chain, bind }] of this.arms.entries()) {
      const sign = i === 0 ? 1 : -1;
      const fingers = new THREE.Vector3(0.96, 0.27, sign * 0.1).normalize();
      const palm = new THREE.Vector3(-0.12, 0.43, sign * 0.92);
      const world = handBasis(fingers, palm).premultiply(this.root.quaternion).multiply(bind);
      const guide = new THREE.Vector3(-0.15, -0.38, -sign * 0.24)
        .applyQuaternion(this.root.quaternion)
        .add(chain[0].getWorldPosition(new THREE.Vector3()));
      this.fitGrip(chain, contact, world, guide, force);
    }
  }

  private fitGrip(
    chain: GripChain,
    point: THREE.Vector3,
    world: THREE.Quaternion,
    guide: THREE.Vector3,
    force: number,
  ) {
    const [, , wrist, grip] = chain;
    const preserve = (bone: THREE.Object3D) => {
      if (!this.adjusted.has(bone)) this.adjusted.set(bone, bone.quaternion.clone());
    };
    const turn = () => {
      const local = wrist.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world);
      wrist.quaternion.slerp(local, force);
    };
    preserve(wrist);
    turn();
    const target = wrist.getWorldPosition(new THREE.Vector3()).add(point)
      .sub(grip.getWorldPosition(new THREE.Vector3()));
    fitLimb(chain, target, force, 0.85, preserve, { pole: guide, rotation: 1 });
    turn();
  }

  dispose() {
    this.animation.dispose();
    const skeletons = new Set<THREE.Skeleton>();
    this.model.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
    });
    for (const skeleton of skeletons) skeleton.dispose();
  }
}

function disposeSource(source: THREE.Object3D) {
  source.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  });
}

export class BasketballOfficials implements OfficialRenderer {
  readonly group = new THREE.Group();
  readonly ready: Promise<boolean>;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private readonly upperSignals = new Map<THREE.AnimationClip, THREE.AnimationClip>();
  private readonly lowerGaits = new Map<THREE.AnimationClip, THREE.AnimationClip>();
  private readonly actors: CourtOfficial[] = [];
  private visibleCrew: VisibleOfficial[] = [];
  private restart?: {
    tick: number;
    routes: { slot: number; start: VisibleOfficial; corners: CourtPoint[]; ticks: number }[];
  };
  private disposed = false;
  private loadSettled = false;
  private stopLoading?: () => void;

  constructor(loader: Pick<GLTFLoader, 'loadAsync'> = new GLTFLoader()) {
    this.ready = this.loadCrew(loader);
  }

  /** A court can draw once it has the crew or has settled on the empty fallback. */
  get prepared() {
    return this.loadSettled;
  }

  private async loadCrew(loader: Pick<GLTFLoader, 'loadAsync'>) {
    const stopped = new Promise<false>((resolve) => {
      this.stopLoading = () => resolve(false);
    });
    const deadline = setTimeout(() => this.stopLoading?.(), OFFICIAL_LOAD_TIMEOUT);
    let source: THREE.Object3D | undefined;
    try {
      const assets = await Promise.race([
        Promise.all([
          loader.loadAsync(officialRig.bank),
          loader.loadAsync(officialRig.model).then(({ scene }) => {
            // Another court can share the loader's in-flight request. Leave it running and
            // release this court's late model when its own loading window has closed.
            if (this.loadSettled || this.disposed) disposeSource(scene);
            else source = scene;
            return scene;
          }),
        ]),
        stopped,
      ]);
      if (!assets || this.disposed) return false;
      const [{ animations }, model] = assets;
      for (const clip of animations) this.clips.set(clip.name, clip);
      for (const phases of Object.values(officialPhases)) {
        for (const phase of phases) this.clip(phase.clip);
      }
      this.clip(officialWalk.clip);
      this.clip(officialPickup.clip);
      model.traverse((node) => {
        if (node.userData.defaultVisible === false) node.visible = false;
      });
      const extent = modelBounds(model);
      const height = extent.max.y - extent.min.y;
      if (!Number.isFinite(height) || height <= 0)
        throw new Error('Invalid basketball official rig');
      limitModelSkinning(model, safeSkinningInfluences(model, basketballSkinningInfluences));
      const actors = Array.from(
        { length: 3 },
        () => new CourtOfficial(model, -extent.min.y, 1.85 / height),
      );
      this.actors.push(...actors);
      this.group.add(...actors.map((actor) => actor.root));
      return true;
    } catch (error) {
      if (!this.disposed) console.warn('Could not load basketball official models', error);
      return false;
    } finally {
      clearTimeout(deadline);
      this.stopLoading = undefined;
      this.loadSettled = true;
      if (source && !this.actors.length) disposeSource(source);
    }
  }

  private clip(name: string) {
    const clip = this.clips.get(name);
    if (!clip) throw new Error(`Missing basketball official clip ${name}`);
    return clip;
  }

  beginStretch(tick: number, officials: readonly CrewPosition[], freeThrow = false) {
    const crew = this.visibleCrew;
    if (crew.length !== 3 || officials.length !== 3) {
      this.restart = undefined;
      return;
    }
    // Keep the visible crew together across a restart that assigns fresh frame slots.
    const options = crew.map((start) =>
      officials.map((end, slot) => {
        const corners = restartCorners(start, end);
        const length = pathLength([start, ...corners, end]);
        // Short free-throw moves stay at a natural walk. Leave time to reach the
        // station across a longer restart by allowing the crew to jog there.
        const pace = freeThrow ? THREE.MathUtils.clamp(length / 2.4, 1.2, 3.5) : 3.5;
        const ticks = Math.max(8, Math.ceil((length * TICK_HZ) / pace));
        return { slot, start, corners, length, ticks };
      }),
    );
    let order: (typeof crewOrders)[number] = crewOrders[0];
    let shortest = Infinity;
    for (const candidate of crewOrders) {
      const travel = candidate.reduce<number>(
        (sum, slot, actor) => sum + options[actor][slot].length,
        0,
      );
      if (travel < shortest) {
        order = candidate;
        shortest = travel;
      }
    }
    this.restart = {
      tick,
      routes: order.map((slot, actor) => options[actor][slot]),
    };
  }

  private movingSamples(stride: number, speed: number, distance?: number): PoseSample[] {
    const run = this.clip(officialPhases['ref-run'][0].clip);
    if (distance === undefined) return [{ clip: run, seconds: stride * run.duration, weight: 1 }];
    const walk = this.clip(officialWalk.clip);
    const runWeight = smooth((speed - 1.85) / 1.8);
    const stops = officialWalk.travel;
    const travelled = distance % stops[stops.length - 1];
    const segment = stops.findIndex((stop) => stop > travelled) - 1;
    const part = (travelled - stops[segment]) / (stops[segment + 1] - stops[segment]);
    const walkPhase = (segment + part) / (stops.length - 1);
    // This take eases to a stop. Blend across its final few frames when another
    // step follows so its feet and shoulders carry into the new cycle.
    const wrap = smooth((walkPhase - 0.84) / 0.16);
    const runPhase = (distance / ((runMove.cycleSpeed! * runMove.ticks) / TICK_HZ)) % 1;
    return [
      {
        clip: walk,
        seconds: mix(officialWalk.from, officialWalk.to, walkPhase),
        weight: (1 - runWeight) * (1 - wrap),
      },
      { clip: walk, seconds: officialWalk.from, weight: (1 - runWeight) * wrap },
      { clip: run, seconds: run.duration * runPhase, weight: runWeight },
    ];
  }

  private samples(
    move: string,
    cursor: number,
    stride: number,
    speed: number,
    weight: number,
    distance?: number,
  ) {
    const def = definitions[move];
    const phases = phaseOf(move);
    if (!def || !phases) throw new Error(`Missing basketball official move ${move}`);
    const time = clipTime(def, cursor);
    if (move === 'ref-stand') {
      return {
        hands: {},
        poses: [
          {
            clip: this.clip('AFSUf'),
            seconds: (0.12 * (1 - Math.cos((2 * Math.PI * time) / def.ticks))) / 2,
            weight,
          },
        ],
      };
    }
    if (move === 'ref-run') {
      const stand = this.clip(officialPhases['ref-stand'][0].clip);
      const k = distance === undefined ? limit(speed / runMove.cycleSpeed!) : smooth(speed / 0.7);
      return {
        hands: {} as CrewPhase,
        poses: [
          { clip: stand, seconds: 0.06, weight: weight * (1 - k) },
          ...this.movingSamples(stride, speed, distance).map((pose) => ({
            ...pose,
            weight: pose.weight * weight * k,
          })),
        ],
      };
    }
    const index = phases.findIndex((phase) => time <= phase.end);
    const phase = phases[index];
    if (!phase) throw new Error(`Official animation timeline ended before ${move} at ${time}`);
    const prior = phases[index - 1];
    const start = prior?.end ?? 0;
    const clip = this.clip(phase.clip);
    const seconds = Math.min(
      clip.duration,
      mix(phase.from ?? 0, phase.to ?? clip.duration, (time - start) / (phase.end - start)),
    );
    const overlap = Math.min(phase.end - start, phase.blend ?? 0);
    const fade = prior && overlap > 0 ? smooth((time - start) / overlap) : 1;
    const poses = [{ clip, seconds, weight: weight * fade }];
    if (prior && fade < 1) {
      const outgoing = this.clip(prior.clip);
      poses.unshift({
        clip: outgoing,
        seconds: prior.to ?? outgoing.duration,
        weight: weight * (1 - fade),
      });
    }
    const hands = prior && fade < 0.5 ? prior : phase;
    const gait = move.startsWith('ref-tip-')
      ? 0
      : distance === undefined
        ? limit(speed / runMove.cycleSpeed!)
        : smooth(speed / 0.7);
    if (gait === 0) return { hands, poses };

    // A signal can outlast a moving official's stride. Keep its arms intact and
    // use the same lower-body gait clock while the official gives the call.
    const signaling = poses.flatMap((pose) => {
      const { clip } = pose;
      let upper = this.upperSignals.get(clip);
      if (!upper) {
        upper = new THREE.AnimationClip(
          clip.name + ':signal',
          clip.duration,
          clip.tracks.filter((track) => !legTrack(track)),
        );
        this.upperSignals.set(clip, upper);
      }
      return [
        { ...pose, weight: pose.weight * (1 - gait) },
        { ...pose, clip: upper, weight: pose.weight * gait },
      ];
    });
    const legs = this.movingSamples(stride, speed, distance).map((pose) => {
      const { clip } = pose;
      let lower = this.lowerGaits.get(clip);
      if (!lower) {
        lower = new THREE.AnimationClip(
          clip.name + ':legs',
          clip.duration,
          clip.tracks.filter(legTrack),
        );
        this.lowerGaits.set(clip, lower);
      }
      return { ...pose, clip: lower, weight: pose.weight * weight * gait };
    });
    return {
      hands,
      poses: [...signaling, ...legs],
    };
  }

  draw<M extends string>(
    before: readonly OfficialFrame<M>[],
    now: readonly OfficialFrame<M>[],
    k: number,
    tick: number,
    history?: (tick: number, slot: number) => OfficialFrame<M> | undefined,
    deadBall = false,
    delivery?: { slot: number; feed?: OfficialDelivery; handover: boolean; ball: THREE.Vector3 },
  ) {
    if (!this.actors.length) return;
    const restart = this.restart && tick >= this.restart.tick ? this.restart : undefined;
    this.visibleCrew = [];
    this.actors.forEach((actor, index) => {
      const route = restart?.routes[index];
      const slot = route?.slot ?? index;
      const b = now[slot];
      actor.root.visible = !!b;
      if (!b) return;
      const a = before[slot] ?? b;
      const same = a.instance === b.instance && a.move === b.move && a.dir === b.dir;
      const outgoing = b.blend;
      const departure =
        k < 1 &&
        outgoing?.start === b.since &&
        tick < b.since &&
        a.move === outgoing.from &&
        a.instance === outgoing.instance &&
        a.dir === outgoing.dir
          ? outgoing
          : null;
      const shown = departure || (!same && tick < b.since) ? a : b;
      const x = mix(a.x, b.x, k);
      const z = mix(a.z, b.z, k);
      const age = restart ? tick - restart.tick : 0;
      const wasSignaling = route?.start.signal;
      const canRelocate = shown.move === 'ref-stand' || shown.move === 'ref-run';
      // A restart can reset the crew's move before its last signal finishes on screen.
      const signalLeft = wasSignaling
        ? definitions[wasSignaling.move].ticks - (wasSignaling.cursor + age)
        : 0;
      const signalWeight = canRelocate && wasSignaling ? smooth((signalLeft + 6) / 6) : 0;
      const cursor = departure
        ? mix(a.cursor, departure.cursor, k)
        : same
          ? mix(a.cursor, b.cursor, k)
          : shown.cursor;
      const fromVelocity = localVelocity(a);
      const toVelocity = departure?.vel ?? (same ? localVelocity(b) : null);
      const velocity: [number, number] = toVelocity
        ? [mix(fromVelocity[0], toVelocity[0], k), mix(fromVelocity[1], toVelocity[1], k)]
        : localVelocity(shown);
      const travel = route ? limit(age / route.ticks) : 1;
      const arrive = travel * travel * (3 - 2 * travel);
      const path = route && travel < 1 && delivery?.slot !== slot
        ? [route.start, ...route.corners, { x, z }]
        : null;
      const length = path ? pathLength(path) : 0;
      const pace = route ? (6 * travel * (1 - travel) * length * TICK_HZ) / route.ticks : 0;
      const distance = length * arrive;
      const at = path ? travelPoint(path, distance) : { x, z };
      const historyAt = (at: number) =>
        restart && at < restart.tick ? undefined : history?.(at, slot);
      const layers = framePoseLayers(shown, cursor, velocity, tick, historyAt);
      const travelWeight = canRelocate && path ? 1 - signalWeight : 0;
      const feed = delivery?.slot === slot ? delivery.feed : undefined;
      const pickupAge = feed?.pickupAt === undefined ? undefined : Math.max(0, tick - feed.pickupAt);
      const pickupWeight = pickupAge === undefined
        ? 0
        : smooth(pickupAge / 5) * smooth((OFFICIAL_PICKUP.ticks - pickupAge) / 5);
      const frameWeight = (1 - signalWeight - travelWeight) * (1 - pickupWeight);
      const poses: PoseSample[] = [];
      let hands: CrewPhase = {};
      let dominant = 0;
      const stride = clipTime(runMove, tick + (index * runMove.ticks) / 3) / runMove.ticks;
      const addPose = (move: string, at: number, speed: number, part: number) => {
        if (part <= 0) return;
        const walked = path
          ? distance
          : deadBall
            ? (at * OFFICIAL_WALK_SPEED) / TICK_HZ
            : undefined;
        const sample = this.samples(move, at, stride, speed, part, walked);
        poses.push(...sample.poses);
        if (part > dominant) {
          dominant = part;
          hands = sample.hands;
        }
      };
      for (const layer of layers)
        addPose(
          layer.from,
          layer.cursor,
          path ? pace : motionOf(layer.vel).speed,
          layer.weight * frameWeight,
        );
      if (wasSignaling)
        addPose(wasSignaling.move, wasSignaling.cursor + age, pace, signalWeight * (1 - pickupWeight));
      addPose('ref-run', age, pace, travelWeight);
      if (pickupAge !== undefined) {
        const clip = this.clip(officialPickup.clip);
        const { secure, ticks } = OFFICIAL_PICKUP;
        const contact = officialPickup.contact;
        const seconds = pickupAge < secure
          ? contact * pickupAge / secure
          : mix(contact, clip.duration, limit((pickupAge - secure) / (ticks - secure)));
        poses.push({ clip, seconds, weight: pickupWeight });
      }
      actor.pose(poses, hands);
      actor.root.position.set(at.x, 0, at.z);
      let facing = lerpAngle(a.facing, b.facing, k);
      if (shown.move === 'ref-run') {
        const speed = Math.hypot(shown.vx, shown.vz);
        const travel = Math.atan2(shown.vz, shown.vx);
        const retreat =
          a.move === 'ref-tip-toss' || (shown.z < 0 && shown.z > -7.2 && shown.vz < -0.5);
        if (!retreat)
          facing = lerpAngle(
            facing,
            travel,
            limit((speed - 0.5) / (deadBall ? 0.8 : 3)) * layers[0].weight,
          );
      }
      if (route && path) {
        const ahead = travelPoint(path, distance + 0.3);
        const behind = travelPoint(path, Math.max(0, distance - 0.3));
        const heading = Math.atan2(ahead.z - behind.z, ahead.x - behind.x);
        const direction = lerpAngle(route.start.facing, heading, limit(age / 12));
        const turn = canRelocate
          ? mix(smooth((travel - 0.82) / 0.18), limit(age / 12), signalWeight)
          : limit(age / 12);
        facing = lerpAngle(direction, facing, turn);
      }
      // Return to the crew's facing as the point comes down. This window is frame-derived.
      const aimAt = (point: number | null, at: number, part: number) => {
        if (point === null) return;
        const aimBlend = smooth(at / 8) * smooth((OFFICIAL_MOVES['ref-point'].ticks - at) / 12);
        facing = lerpAngle(facing, point - officialRig.pointAngle, aimBlend * part);
      };
      for (const layer of layers) {
        if (layer.from !== 'ref-point') continue;
        const prior = layer.at === undefined ? shown : (historyAt(layer.at) ?? a);
        if (prior.move === 'ref-point') aimAt(prior.aim, layer.cursor, layer.weight * frameWeight);
      }
      if (wasSignaling?.move === 'ref-point')
        aimAt(wasSignaling.aim, wasSignaling.cursor + age, signalWeight);
      actor.root.rotation.y = -facing;
      const continuing = signalWeight > 0.5 ? wasSignaling : undefined;
      const move = continuing?.move ?? shown.move;
      const aim = continuing?.aim ?? shown.aim;
      const signalCursor = continuing ? continuing.cursor + age : cursor;
      const signaling = definitions[move].kind === 'once' && move !== 'ref-tip-toss';
      this.visibleCrew.push({
        x: actor.root.position.x,
        z: actor.root.position.z,
        facing: -actor.root.rotation.y,
        signal: signaling ? { move, cursor: signalCursor, aim } : undefined,
      });
      if (shown.move === 'ref-tip-ready' || shown.move === 'ref-tip-toss')
        actor.tip(
          shown.move === 'ref-tip-ready' ? 0 : cursor,
          shown.move === 'ref-tip-ready' ? layers[0].weight : 1,
        );
      if (delivery && feed && !feed.collecting &&
          (pickupAge === undefined || pickupAge >= OFFICIAL_PICKUP.secure))
        actor.feed(delivery.ball, feed.feedAt < 0 ? 0 : Math.max(0, tick - feed.feedAt), delivery.handover);
    });
  }

  dispose() {
    this.disposed = true;
    this.stopLoading?.();
    for (const actor of this.actors) actor.dispose();
  }
}
