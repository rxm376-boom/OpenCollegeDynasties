import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { clipTime, localVelocity, pickClip, spacePhase } from '../../../../lib/dynasty/live/clips';
import {
  footballForwardPair,
  isFootballForwardGait,
} from '../../../../lib/dynasty/live/football-gait';
import {
  TICK_HZ,
  type BaseFrame,
  type Blend,
  type MoveDef,
  type OfficialFrame,
  type PlayerFrame,
} from '../../../../lib/dynasty/live/core';
import {
  ANCHORS,
  isTackleReaction,
  METRES_PER_YARD,
  MOVES,
  PASS_BLOCK_STRIKE,
  tackleEndsStanding,
  TACKLE_REACTIONS,
  type Frame as FootballFrame,
  type Move,
} from '../../../../lib/dynasty/live/football';
import {
  footballStance,
  type FootballFootFrame,
  type FootballGripHistory,
  type FootballOfficialHistory,
} from '../../../../lib/dynasty/live/football-reel';
import {
  framePoseLayers,
  type FramePose,
  type PoseLayer,
} from '../../../../lib/dynasty/live/pose-layers';
import {
  footballFootTargets,
  smooth,
  type Foot,
  type FootballFootHistory,
} from './football-footwork';
import { BoxOfficials } from '../box-officials';
import { BoxPlayers, type BoxStyle } from '../box-players';
import { footballBallLaces, footballBallRotation } from './football-ball-pose';
import { hasFieldingGait, lowerBodyGaitMix, lowerBodyGaitPhase } from './football-fielding-motion';
import {
  footballContactLunge,
  footballDiveWindup,
  footballPairedContact,
  footballTackleLanding,
  footballTackleSpacing,
} from './football-tackle-motion';
import { ActorHead } from './actor-head';
import { PlayerHeadLibrary, footballSkinTint } from './player-head';
import {
  resolveAppearance,
  type PlayerAppearance,
} from '../../../../lib/dynasty/player-appearance';
import { SkinnedInstanceDraws } from './skinned-instance-draws';
import {
  footballSkinningInfluences,
  limitMaterialSkinning,
  limitModelSkinning,
  safeSkinningInfluences,
  type SkinningInfluences,
} from './skinning-influences';
import { COIN_RELEASE_SECONDS, COIN_TOSS_SECONDS } from '../football-pregame';
import type { TouchdownMark } from '../football-touchdown';
import {
  attachFootballFace,
  footballBuildMorphs,
  footballUniformTint,
  footballSkinSurface,
  footballHelmetHair,
  prepareFootballBatches,
  prepareFootballPlayerLayers,
} from './football-mesh-batches';
import { fitLimb, type Chain, type GripChain as Arm } from './fit-limb';
import { prepareFootballUniformTextures } from './football-uniform-textures';
import { JerseyLabels, jerseyPrint, type JerseyProfile } from './jersey-labels';
import {
  bindJersey,
  jerseyOf,
  loadJerseyDigits,
  prepareFootballJerseyDigits,
} from './jersey-numbers';
import { FramePoseMixer, modelBounds, type PoseSample } from './frame-pose-mixer';
import {
  footballCarry,
  footballCatchHands,
  footballClipName,
  footballDiveTake,
  footballGroundPose,
  footballLoopSeam,
  footballOfficialRig,
  footballOfficials,
  footballPlayers,
  footballRig,
  footballRunningThrowTake,
  footballSnapTake,
  footballStrideTake,
  footballTackleReaction,
  type FootballClips,
} from './football-binding';

const mix = THREE.MathUtils.lerp;
const clamp = (k: number) => THREE.MathUtils.clamp(k, 0, 1);
const mixAngle = (a: number, b: number, k: number) =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const playerPrefix = footballRig.prefix;

function repairGetUpForearms(animations: THREE.AnimationClip[], model: THREE.Object3D) {
  const names = new Set(
    footballPlayers.binding.moves['get-up'].clips.flatMap((clip) => {
      const source = footballPlayers.phases.get(clip)![0].source;
      return [footballClipName(source, false), footballClipName(source, true)];
    }),
  );
  for (const clip of animations) {
    if (!names.has(clip.name)) continue;
    for (const side of ['l', 'r']) {
      const forearm = model.getObjectByName(playerPrefix + side + 'forearm');
      const wrist = model.getObjectByName(playerPrefix + side + 'wrist');
      if (forearm && wrist?.parent === forearm) repairGetUpForearm(clip, forearm, wrist);
    }
  }
}

function repairGetUpForearm(
  clip: THREE.AnimationClip,
  forearm: THREE.Object3D,
  wrist: THREE.Object3D,
) {
  const forearmTrack = clip.tracks.find(({ name }) => name === `${forearm.name}.quaternion`);
  const wristTrack = clip.tracks.find(({ name }) => name === `${wrist.name}.quaternion`);
  if (!forearmTrack || !wristTrack) return;

  // Near a half turn, blending the rolling forearm with its rest helper pinches the skin.
  const axis = wrist.position.clone().normalize();
  const inverseRest = forearm.quaternion.clone().invert();
  const limit = THREE.MathUtils.degToRad(110);
  const samplesPerSecond = 2 * TICK_HZ;
  const sampleArm = new THREE.QuaternionLinearInterpolant(
    forearmTrack.times,
    forearmTrack.values,
    4,
  );
  const sampleWrist = new THREE.QuaternionLinearInterpolant(wristTrack.times, wristTrack.values, 4);
  const times = [
    ...new Set([
      ...forearmTrack.times,
      ...wristTrack.times,
      ...Array.from({ length: Math.ceil(clip.duration * samplesPerSecond) }, (_, i) =>
        Math.fround(i / samplesPerSecond),
      ),
    ]),
  ].sort((a, b) => a - b);
  const armValues: number[] = [];
  const wristValues: number[] = [];
  const roll = new THREE.Quaternion();
  const arm = new THREE.Quaternion();
  const hand = new THREE.Quaternion();
  const change = new THREE.Quaternion();
  for (const t of times) {
    arm.fromArray(sampleArm.evaluate(t));
    hand.fromArray(sampleWrist.evaluate(t));
    roll.multiplyQuaternions(inverseRest, arm);
    const theta = 2 * Math.atan2(roll.x * axis.x + roll.y * axis.y + roll.z * axis.z, roll.w);
    const twist = Math.atan2(Math.sin(theta), Math.cos(theta));
    const limited = THREE.MathUtils.clamp(twist, -limit, limit);
    change.setFromAxisAngle(axis, limited - twist);
    arm.multiply(change);
    // The inverse change keeps the wrist in the same position and orientation.
    hand.premultiply(change.invert());
    arm.toArray(armValues, armValues.length);
    hand.toArray(wristValues, wristValues.length);
  }
  clip.tracks[clip.tracks.indexOf(forearmTrack)] = new THREE.QuaternionKeyframeTrack(
    forearmTrack.name,
    times,
    armValues,
  );
  clip.tracks[clip.tracks.indexOf(wristTrack)] = new THREE.QuaternionKeyframeTrack(
    wristTrack.name,
    times,
    wristValues,
  );
}

function sampleMove(
  set: FootballClips,
  clips: ReadonlyMap<string, THREE.AnimationClip>,
  name: string,
  tick: number,
  mirror: boolean,
  weight: number,
  move?: string,
): PoseSample[] {
  const phases = set.phases.get(name);
  if (!phases) throw new Error(`Football motion ${name} has no timeline`);
  const sample = (at: number, weight: number) => {
    const index = phases.findIndex((phase) => at <= phase.end);
    const phase = phases[index];
    if (!phase) throw new Error(`Football motion ${name} ends before tick ${at}`);
    const start = phases[index - 1]?.end ?? 0;
    const k = (at - start) / (phase.end - start);
    const key = footballClipName(phase.source, mirror !== !!phase.mirror);
    const clip = clips.get(key);
    if (!clip) throw new Error(`Missing football clip ${key}`);
    return {
      clip,
      seconds: Math.min(clip.duration, mix(phase.from, phase.to ?? clip.duration, k)),
      weight,
    };
  };
  const seam = move && footballLoopSeam(move, tick, phases[phases.length - 1].end);
  return seam
    ? [sample(seam.from, weight * (1 - seam.weight)), sample(seam.to, weight * seam.weight)]
    : [sample(tick, weight)];
}

type MotionFrame = Omit<OfficialFrame<string>, 'aim'>;
type MotionPose = FramePose &
  Pick<FootballFootFrame, 'partner' | 'stance' | 'throwFootwork' | 'underCenterSnap'>;
type MotionHistory = (tick: number) => MotionPose | undefined;
const SIDE_BLEND_TICKS = 6;

class FootballAnimation {
  private readonly defs: Readonly<Record<string, MoveDef>>;
  private readonly usesStrideSpace: boolean;
  private clips = new Map<string, THREE.AnimationClip>();
  private readonly recoveryTurns = new WeakMap<
    THREE.AnimationClip,
    Map<number, THREE.AnimationClip>
  >();
  private readonly fieldingMasks = new WeakMap<
    THREE.AnimationClip,
    {
      body: THREE.AnimationClip;
      legs: THREE.AnimationClip;
    }
  >();

  constructor(private readonly set: FootballClips) {
    this.defs = set.moves;
    this.usesStrideSpace = set === footballPlayers;
  }

  load(animations: THREE.AnimationClip[]) {
    this.clips = new Map(animations.map((clip) => [clip.name, clip]));
  }

  samples(
    frame: MotionPose,
    id: string,
    cursor: number,
    velocity: Blend<string>['vel'],
    time: number,
    history: MotionHistory,
    stance?: FootballFootFrame['stance'],
    participants?: { slot: number; at: FootballFootHistory; grapple?: number; stature?: number },
  ) {
    // These loops already share one phase and blend by speed. Fading from the
    // old loop would mix a frozen step over the same feet as they move.
    const sharedGait =
      this.usesStrideSpace &&
      frame.blend &&
      isFootballForwardGait(frame.move) &&
      isFootballForwardGait(frame.blend.from);
    const layers = framePoseLayers(
      sharedGait ? { ...frame, blend: null } : frame,
      cursor,
      velocity,
      time,
      history,
      (pose, tick) => this.sideBlend(pose, tick, history),
    );
    const parts = layers.flatMap(({ from, dir, instance, cursor, vel, weight, at }) => {
      if (weight <= 0) return [];
      const tackleReaction = isTackleReaction(from);
      const fielding = this.usesStrideSpace && hasFieldingGait(from);
      const recovery = from === 'get-up' || from === 'on-ground';
      const assisted = from === 'helped-up';
      const runningThrow = from === 'throw-run';
      const snaps = from === 'snap';
      const prior =
        at !== undefined &&
        (from === 'stance-two' ||
          tackleReaction ||
          from === 'tackle-dive' ||
          from === 'missed-tackle' ||
          fielding ||
          recovery ||
          assisted ||
          runningThrow ||
          snaps)
          ? history(at)
          : undefined;
      const move = from === 'stance-two' ? ((prior ? prior.stance : stance) ?? from) : from;
      const def = this.defs[move];
      const pose = at === undefined ? frame : prior;
      const ground =
        recovery && participants
          ? footballGroundPose(
              { move: from, id, since: pose?.since ?? -1 },
              participants.slot,
              participants.at,
            )
          : undefined;
      const actionPick =
        runningThrow && pose?.throwFootwork !== undefined
          ? { clip: footballRunningThrowTake(pose.throwFootwork), mirror: dir < 0 }
          : snaps && pose?.underCenterSnap !== undefined
            ? { clip: footballSnapTake(pose.underCenterSnap), mirror: false }
            : undefined;
      const pick = ground ?? actionPick ?? pickClip(this.set.binding, move, dir, id, instance);
      if (!def || !pick) throw new Error(`Missing live binding for ${move}`);
      if (this.usesStrideSpace && isFootballForwardGait(move)) {
        const { slow, fast, fasterWeight } = footballForwardPair(Math.hypot(...vel));
        const phase = spacePhase(def, cursor);
        const step = (name: typeof slow, part: number) =>
          sampleMove(
            this.set,
            this.clips,
            footballStrideTake(name, id),
            phase * this.defs[name].ticks,
            false,
            part * weight,
            name,
          );
        const walking = step(slow, 1 - fasterWeight);
        return fasterWeight ? [...walking, ...step(fast, fasterWeight)] : walking;
      }
      let name = pick.clip,
        sampleAt = clipTime(def, cursor),
        mirror = pick.mirror;
      if (pose && participants) {
        const { slot, at } = participants;
        const partner = pose.partner ?? -1;
        if (tackleReaction) {
          const lead = partner >= 0 ? at(pose.since, partner) : undefined;
          name = footballTackleReaction(
            from,
            slot,
            lead,
            lead && footballDiveTake(lead, partner, at),
          );
        } else if (move === 'tackle-dive') {
          const take = footballDiveTake({ ...pose, id, move }, slot, at);
          if (take !== undefined) name = this.set.binding.moves[move].clips[take];
        } else if (move === 'missed-tackle') {
          const launch = at(pose.since - 1, slot);
          if (launch?.id === id && launch.move === 'tackle-dive') {
            // Keep the airborne player's take through the landing. The standing
            // whiff starts with its feet underneath it and cannot take over here.
            const dive = MOVES['tackle-dive'],
              clips = this.set.binding.moves['tackle-dive'].clips,
              take = footballDiveTake(launch, slot, at),
              begin = Math.min(dive.markers!.contact!, launch.cursor + 1);
            name =
              take === undefined
                ? (pickClip(this.set.binding, 'tackle-dive', launch.dir, id, launch.instance)
                    ?.clip ?? clips[0])
                : clips[take];
            mirror = false;
            sampleAt = clipTime(dive, mix(begin, dive.ticks, clamp(cursor / def.ticks)));
          } else {
            // An upright defender can lose his grip and stagger back to his feet.
            // The missed-dive clip ends on the turf and cannot blend into that gait.
            const stagger = pickClip(this.set.binding, 'stumble', 0, id, instance);
            if (stagger) {
              name = stagger.clip;
              mirror = stagger.mirror;
              const recovery = MOVES.stumble;
              sampleAt = clipTime(recovery, recovery.ticks * clamp(cursor / def.ticks));
            }
          }
        }
      }
      const authored = this.turnRecovery(
        sampleMove(this.set, this.clips, name, ground?.cursor ?? sampleAt, mirror, weight, move),
        ground?.yaw,
      );
      if (assisted && pose && participants) {
        const contact = MOVES['helped-up'].markers!.contact!;
        const progress = clamp(cursor / contact);
        const reach = smooth((progress - 0.3) / 0.7);
        if (reach < 1) {
          const prep = footballGroundPose(
            { move: 'get-up', id, since: pose.since },
            participants.slot,
            participants.at,
          );
          if (prep) {
            // Leave the actual landing through a grounded rise before meeting the reaching hand.
            const rising = this.turnRecovery(
              sampleMove(
                this.set,
                this.clips,
                prep.clip,
                progress * 0.7 * MOVES['get-up'].ticks,
                prep.mirror,
                weight * (1 - reach),
              ),
              prep.yaw,
            );
            for (const part of authored) part.weight *= reach;
            return [...rising, ...authored];
          }
        }
      }
      // Engaged bodies move with the worker's block. Keep the arms fitted and
      // let the feet adjust in the direction the pair is actually moving.
      const engaged = move === 'block-engage';
      if (engaged) return this.withLowerBodyGait(authored, id, vel, spacePhase(def, cursor));
      if (move === 'dropback')
        return this.withLowerBodyGait(
          authored,
          id,
          [-Math.hypot(...vel), 0],
          spacePhase(def, cursor),
        );
      const standingTackler = from.startsWith('tackle-') && from !== 'tackle-dive';
      const gait = fielding
        ? 1
        : tackleReaction || standingTackler
          ? (participants?.grapple ?? 0)
          : 0;
      return gait && pose
        ? this.withLowerBodyGait(
            authored,
            id,
            vel,
            lowerBodyGaitPhase(pose, cursor, at ?? time, vel, history, participants?.stature),
            gait,
          )
        : authored;
    });
    const carryWeight = this.usesStrideSpace
      ? layers.reduce(
          (weight, layer) => weight + (footballCarry.moves.has(layer.from) ? layer.weight : 0),
          0,
        )
      : 0;
    return { parts, layers, carryWeight };
  }

  private turnRecovery(parts: PoseSample[], yaw?: number) {
    if (!yaw) return parts;
    for (const part of parts) {
      let turns = this.recoveryTurns.get(part.clip);
      if (!turns) this.recoveryTurns.set(part.clip, (turns = new Map()));
      let oriented = turns.get(yaw);
      if (!oriented) {
        const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        const local = new THREE.Quaternion();
        const tracks = part.clip.tracks.map((track) => {
          if (track.name !== footballRig.prefix + 'motion.quaternion') return track;
          const adjusted = track.clone();
          for (let i = 0; i < adjusted.values.length; i += 4)
            local.fromArray(adjusted.values, i).premultiply(turn).toArray(adjusted.values, i);
          return adjusted;
        });
        oriented = new THREE.AnimationClip(part.clip.name, part.clip.duration, tracks);
        turns.set(yaw, oriented);
      }
      part.clip = oriented;
    }
    return parts;
  }

  private withLowerBodyGait(
    authored: PoseSample[],
    id: string,
    velocity: Blend<string>['vel'],
    phase: number,
    strength = 1,
  ) {
    const gait = lowerBodyGaitMix(velocity);
    if (!gait) return authored;
    const weight = authored.reduce((total, part) => total + part.weight, 0);
    const gaitWeight = gait.weight * strength;
    const parts = authored.flatMap((part) => {
      const mask = this.fieldingMask(part.clip);
      return [
        { ...part, clip: mask.body },
        { ...part, clip: mask.legs, weight: part.weight * (1 - gaitWeight) },
      ];
    });
    for (const step of gait.parts) {
      if (!step.weight) continue;
      const def = this.defs[step.move];
      for (const part of sampleMove(
        this.set,
        this.clips,
        footballStrideTake(step.move, id),
        clipTime(def, phase * def.ticks),
        step.mirror,
        step.weight * gaitWeight * weight,
        step.move,
      ))
        parts.push({ ...part, clip: this.fieldingMask(part.clip).legs });
    }
    return parts;
  }

  private fieldingMask(clip: THREE.AnimationClip) {
    let mask = this.fieldingMasks.get(clip);
    if (!mask) {
      const belowPads = /^(?:main|motion|[lr](?:hip|knee|ankle|ball|toe|foot))\./;
      const lower = (track: THREE.KeyframeTrack) =>
        belowPads.test(track.name.slice(playerPrefix.length));
      mask = {
        body: new THREE.AnimationClip(
          clip.name + '-body',
          clip.duration,
          clip.tracks.filter((track) => !lower(track)),
        ),
        legs: new THREE.AnimationClip(
          clip.name + '-legs',
          clip.duration,
          clip.tracks.filter(lower),
        ),
      };
      this.fieldingMasks.set(clip, mask);
    }
    return mask;
  }

  private sideBlend(
    pose: FramePose,
    tick: number,
    history: MotionHistory,
  ): Blend<string> | undefined {
    if (!this.defs[pose.move].sided) return;
    const first = Math.max(
      pose.since + 1,
      (pose.blend?.start ?? -1) + 1,
      tick - SIDE_BLEND_TICKS + 1,
    );
    let next = history(tick);
    for (let at = tick; next && at >= first; at--) {
      const prior = history(at - 1);
      if (
        !prior ||
        prior.id !== pose.id ||
        prior.move !== pose.move ||
        prior.instance !== pose.instance
      )
        return;
      if (prior.dir < 0 !== next.dir < 0)
        return {
          from: prior.move,
          dir: prior.dir,
          instance: prior.instance,
          cursor: pose.move === 'shuffle' ? prior.cursor : next.cursor,
          vel: localVelocity(prior),
          start: at,
          ticks: SIDE_BLEND_TICKS,
        };
      next = prior;
    }
  }

  pose(name: string, tick: number) {
    return sampleMove(this.set, this.clips, name, tick, false, 1);
  }

  carry(mirror: boolean) {
    return this.clips.get(footballClipName(footballCarry.source, mirror))!;
  }
}

function drawMotion<F extends MotionFrame>(a: F, b: F, tick: number, k: number) {
  const same = a.move === b.move && a.instance === b.instance;
  const starts = b.blend;
  const departing = !same && tick < b.since;
  const departure =
    departing &&
    starts?.start === b.since &&
    starts.from === a.move &&
    starts.instance === a.instance &&
    starts.dir === a.dir
      ? starts
      : undefined;
  const shown = departing || (same && a.dir !== b.dir && k < 1) ? a : b;
  const cursor =
    same && a.move === 'shuffle' && a.dir !== b.dir
      ? shown.cursor
      : departure
        ? mix(a.cursor, departure.cursor, k)
        : same
          ? mix(a.cursor, b.cursor, k)
          : shown.cursor;
  const end = departure?.vel ?? (same ? localVelocity(b) : undefined);
  const between = end && k < 1;
  const velocity = localVelocity(between ? a : shown);
  if (between) {
    velocity[0] = mix(velocity[0], end[0], k);
    velocity[1] = mix(velocity[1], end[1], k);
  }
  return { shown, cursor, velocity };
}

const armSides = ['left', 'right'] as const;
type Hands = (typeof armSides)[number] | 'both';
const RELEASE_BLEND_TICKS = 4;
const ballHand = (anchor: string | null | undefined) =>
  anchor ? ANCHORS[anchor as keyof typeof ANCHORS]?.hand : undefined;
const ballAxis = new THREE.Vector3(1, 0, 0);
const gripToBall = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const otherBallGrip = new THREE.Quaternion();
const kickMoves = new Set(['kick-off', 'kick-onside', 'kick-field-goal', 'punt']);
type PlayerRig = {
  arms: Record<Foot, Arm>;
  legs: Record<Foot, Chain>;
  rightToe: THREE.Object3D;
  pelvis: THREE.Object3D;
};
type CarryTrack = { node: THREE.Object3D; pose: THREE.Quaternion };

class FootballCharacter {
  readonly root = new THREE.Group();
  readonly head?: ActorHead;
  private look?: PlayerAppearance;
  private wearer?: string;
  readonly model: THREE.Object3D;
  private readonly mixer: FramePoseMixer;
  private readonly materials: THREE.MeshStandardMaterial[] = [];
  private readonly adjustable = new Map<THREE.Object3D, THREE.Quaternion>();
  private readonly carryTracks = new Map<THREE.AnimationClip, CarryTrack[]>();
  private readonly rig: PlayerRig | null;
  private readonly coinGrip: [THREE.Object3D, THREE.Object3D] | null;
  private readonly coinThumb = new THREE.Vector3();
  private readonly batches: { mesh: THREE.Mesh; members: THREE.Object3D[] }[] = [];
  private readonly meshes: {
    mesh: THREE.Mesh;
    materials: THREE.Material | THREE.Material[];
  }[] = [];
  private readonly parts = new Map<string, THREE.Mesh>();
  private readonly diffuseMaterials = new Map<
    THREE.MeshStandardMaterial,
    THREE.MeshLambertMaterial
  >();
  private readonly materialDetail: {
    material: THREE.MeshStandardMaterial;
    normal: THREE.Texture;
  }[] = [];
  private readonly shape: { mesh: THREE.Mesh; thin: number; heavy: number }[] = [];
  torsoDepth = 0.14;
  readonly jerseyPrint = jerseyPrint();
  private batched = true;
  private lightweightLighting = false;

  constructor(
    source: THREE.Object3D,
    floor: number,
    player: boolean,
    private readonly influences: SkinningInfluences,
    digits?: THREE.Texture,
    labels?: THREE.Texture,
    heads?: PlayerHeadLibrary,
  ) {
    this.model = clone(source);
    this.model.position.y = -floor;
    // Both authored rigs face +Z. The live field uses +X at facing zero.
    this.model.rotation.y = Math.PI / 2;
    this.root.name = player ? 'football-player' : 'football-official';
    this.root.add(this.model);
    this.root.visible = false;
    const copies = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
    const authoredSkins = new Map<string, THREE.Skeleton>();
    source.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) authoredSkins.set(node.name, node.skeleton);
    });
    const actorSkins = new Map<THREE.Skeleton, THREE.Skeleton>();
    const materialFor = (original: THREE.MeshStandardMaterial) => {
      let copy = copies.get(original);
      if (!copy) {
        copy = original.clone();
        if (digits && labels && copy.name === 'torso')
          bindJersey(copy, { digits, labels, kind: 'football', print: this.jerseyPrint });
        copies.set(original, copy);
        this.materials.push(copy);
        if (copy.normalMap) this.materialDetail.push({ material: copy, normal: copy.normalMap });
      }
      return copy;
    };
    this.model.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) {
        node.frustumCulled = false;
        // SkeletonUtils clones a palette for every mesh. All pieces from the same authored skin
        // can share one palette inside this actor, including when the individual draws are used.
        const authored = authoredSkins.get(node.name);
        if (authored) {
          const shared = actorSkins.get(authored);
          if (shared) node.skeleton = shared;
          else actorSkins.set(authored, node.skeleton);
        }
      }
      if (!(node instanceof THREE.Mesh)) return;
      this.parts.set(node.name, node);
      node.castShadow = true;
      const members = node.userData.footballBatchMembers as string[] | undefined;
      if (members)
        this.batches.push({
          mesh: node,
          members: members.map((name) => this.model.getObjectByName(name)!),
        });
      if (player)
        node.material = Array.isArray(node.material)
          ? node.material.map(materialFor)
          : materialFor(node.material);
      this.meshes.push({ mesh: node, materials: node.material });
    });
    if (player) limitModelSkinning(this.model, influences);
    this.mixer = new FramePoseMixer(this.model);
    const thumb = player
      ? null
      : this.model.getObjectByName(footballOfficialRig.prefix + 'rthumbHi');
    const index = player
      ? null
      : this.model.getObjectByName(footballOfficialRig.prefix + 'rindexMid');
    this.coinGrip = thumb && index ? [thumb, index] : null;
    const bone = (name: string) => {
      const node = this.model.getObjectByName(playerPrefix + name);
      if (!node) throw new Error(`Missing football rig joint ${name}`);
      return node;
    };
    const arm = (side: 'l' | 'r'): Arm => [
      bone(side + 'shoulder'),
      bone(side + 'elbow'),
      bone(side + 'wrist'),
      bone(side.toUpperCase() + 'FOOTBALL'),
    ];
    const leg = (side: 'l' | 'r'): Chain => [
      bone(side + 'hip'),
      bone(side + 'knee'),
      bone(side + 'ankle'),
    ];
    this.rig = player
      ? {
          arms: { left: arm('l'), right: arm('r') },
          legs: { left: leg('l'), right: leg('r') },
          rightToe: bone('rtoe'),
          pelvis: bone('main'),
        }
      : null;
    if (player)
      this.model.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || !node.morphTargetDictionary) return;
        const thin = node.morphTargetDictionary[footballBuildMorphs.thin];
        const heavy = node.morphTargetDictionary[footballBuildMorphs.heavy];
        if (thin !== undefined && heavy !== undefined) this.shape.push({ mesh: node, thin, heavy });
      });
    if (heads) {
      const fallback = [...this.parts.values()].filter(
        (part) =>
          part.name.startsWith('football-face-') ||
          (!Array.isArray(part.material) && footballHelmetHair.test(part.material.name)),
      );
      this.head = new ActorHead(this.model, this.root, 'football', heads, fallback);
    }
  }

  setIdentity(id: string, saved?: PlayerAppearance) {
    if (this.wearer === id && this.look === saved) return;
    this.wearer = id;
    this.look = saved;
    this.head?.setIdentity(id, saved);
    const tint = footballSkinTint(resolveAppearance('football', id, saved), new THREE.Color());
    for (const material of this.materials) {
      if (!footballSkinSurface.test(material.name)) continue;
      material.color.copy(tint);
      this.diffuseMaterials.get(material)?.color.copy(tint);
    }
  }

  get canShareDraws() {
    return this.root.visible && this.model.visible;
  }

  instancePart(name: string) {
    return this.parts.get(name);
  }

  setBuild(weight: number) {
    for (const { mesh, thin, heavy } of this.shape) {
      mesh.morphTargetInfluences![thin] = Math.max(0, -weight);
      mesh.morphTargetInfluences![heavy] = Math.max(0, weight);
    }
    // Match the front of the pads used as a contact surface.
    this.torsoDepth = (0.14 + 0.028 * weight) * this.root.scale.y;
  }

  setBatched(on: boolean) {
    this.batched = on;
    this.updateBatchVisibility();
  }

  private diffuseMaterial(source: THREE.Material) {
    if (!(source instanceof THREE.MeshStandardMaterial)) return source;
    let material = this.diffuseMaterials.get(source);
    if (material) return material;
    // Keep the authored colors, texture, cutouts and depth state on the cheaper diffuse shader.
    material = new THREE.MeshLambertMaterial();
    THREE.Material.prototype.copy.call(material, source);
    material.color.copy(source.color);
    material.map = source.map;
    material.alphaMap = source.alphaMap;
    material.emissive.copy(source.emissive);
    material.emissiveIntensity = source.emissiveIntensity;
    material.emissiveMap = source.emissiveMap;
    material.normalMap = source.normalMap;
    material.normalMapType = source.normalMapType;
    material.normalScale.copy(source.normalScale);
    const jersey = jerseyOf(source);
    if (jersey) bindJersey(material, jersey);
    limitMaterialSkinning(material, this.influences);
    this.diffuseMaterials.set(source, material);
    return material;
  }

  setMaterials(simplerMaterials: boolean, lightweightLighting: boolean) {
    for (const { material, normal } of this.materialDetail) {
      const map = simplerMaterials ? null : normal;
      if (material.normalMap === map) continue;
      material.normalMap = map;
      material.needsUpdate = true;
      const diffuse = this.diffuseMaterials.get(material);
      if (diffuse) {
        diffuse.normalMap = map;
        diffuse.needsUpdate = true;
      }
    }
    if (this.lightweightLighting === lightweightLighting) return;
    this.lightweightLighting = lightweightLighting;
    for (const { mesh, materials } of this.meshes) {
      mesh.material = !lightweightLighting
        ? materials
        : Array.isArray(materials)
          ? materials.map((material) => this.diffuseMaterial(material))
          : this.diffuseMaterial(materials);
    }
  }

  private updateBatchVisibility() {
    for (const { mesh, members } of this.batches) {
      mesh.visible = this.batched;
      for (const part of members) part.visible = !this.batched;
    }
  }

  pose(parts: readonly PoseSample[]) {
    for (const [node, old] of this.adjustable) node.quaternion.copy(old);
    this.adjustable.clear();
    this.model.position.x = this.model.position.z = 0;
    this.mixer.pose(parts);
  }

  coinHand(out: THREE.Vector3) {
    if (!this.coinGrip) return false;
    this.coinGrip[0].getWorldPosition(this.coinThumb);
    this.coinGrip[1].getWorldPosition(out).lerp(this.coinThumb, 0.5);
    out.y += 0.018;
    return true;
  }

  private preserve(node: THREE.Object3D) {
    if (!this.adjustable.has(node)) this.adjustable.set(node, node.quaternion.clone());
  }

  carry(clip: THREE.AnimationClip, left: boolean, weight: number) {
    let tracks = this.carryTracks.get(clip);
    if (!tracks) {
      const arm = left ? /^l/ : /^r/;
      tracks = [];
      for (const track of clip.tracks) {
        const [name, property] = track.name.split('.');
        const bone = name.slice(playerPrefix.length);
        if (
          property !== 'quaternion' ||
          !arm.test(bone) ||
          !/shoulder|clavicle|elbow|wrist|thumb|index|middle|ring|pinky/.test(bone)
        )
          continue;
        const node = this.model.getObjectByName(name)!;
        const pose = new THREE.Quaternion().fromArray(track.values);
        tracks.push({ node, pose });
      }
      this.carryTracks.set(clip, tracks);
    }
    for (const { node, pose } of tracks) {
      this.preserve(node);
      node.quaternion.slerp(pose, weight);
    }
  }

  plantFoot(side: Foot, target: THREE.Vector3, weight: number) {
    fitLimb(this.rig!.legs[side], target, weight, 0.48, (bone) => this.preserve(bone));
  }

  strikeBall(
    point: { x: number; y: number; z: number },
    radius: number,
    weight: number,
    punt: boolean,
  ) {
    const { rightToe, legs } = this.rig!;
    const leg = legs.right;
    const desired = new THREE.Vector3(point.x, point.y, point.z);
    const approach = desired.clone().sub(this.root.position).setY(0);
    if (approach.lengthSq() > 1.8 ** 2) return;
    desired.addScaledVector(approach.normalize(), -radius);
    desired.y -= radius * 0.25;
    const ankle = leg[2].getWorldPosition(new THREE.Vector3());
    const target = ankle.clone().add(desired).sub(rightToe.getWorldPosition(new THREE.Vector3()));
    const hip = leg[0].getWorldPosition(new THREE.Vector3());
    const knee = leg[1].getWorldPosition(new THREE.Vector3());
    const overreach = target.distanceTo(hip) - hip.distanceTo(knee) - knee.distanceTo(ankle);
    if (overreach > 0) {
      // The striker shifts their weight over the plant. Keep the support shoe down and
      // leave the authoritative body root in place while the hips come into the swing.
      const support = legs.left[2].getWorldPosition(new THREE.Vector3());
      const shift = this.root.worldToLocal(
        this.root
          .getWorldPosition(new THREE.Vector3())
          .addScaledVector(approach, Math.min(0.34, overreach * 1.25) * weight),
      );
      this.model.position.x = shift.x;
      this.model.position.z = shift.z;
      this.model.updateWorldMatrix(false, true);
      this.plantFoot('left', support, 1);
    }
    fitLimb(leg, target, weight, punt ? 0.83 : 0.63, (bone) => this.preserve(bone));
  }

  private reachArm(side: Foot, target: THREE.Vector3, weight: number, maxOffset: number) {
    const arms = this.rig!.arms;
    const arm = arms[side];
    const shoulder = arm[0].getWorldPosition(new THREE.Vector3());
    const outward = shoulder
      .clone()
      .sub(arms[side === 'left' ? 'right' : 'left'][0].getWorldPosition(new THREE.Vector3()))
      .normalize();
    const guide = shoulder.clone().addScaledVector(outward, 0.38 * this.root.scale.y);
    guide.y -= 0.36 * this.root.scale.y;
    const gap = arm[2].getWorldPosition(new THREE.Vector3()).distanceTo(target);
    const pole = arm[1]
      .getWorldPosition(new THREE.Vector3())
      .lerp(guide, 0.65 * smooth(gap / 0.45));
    fitLimb(arm, target, weight, maxOffset, (bone) => this.preserve(bone), {
      pole,
      rotation: 0,
      minimumElbowAngle: Math.PI / 4,
    });
  }

  holdBall(hand: Hands, ball: THREE.Vector3, weight = 1) {
    const arms = this.rig!.arms;
    const socket = (side: Foot) => arms[side][3].getWorldPosition(new THREE.Vector3());
    const spread =
      hand === 'both'
        ? socket('left').sub(socket('right')).clampLength(0, 0.1).multiplyScalar(0.5)
        : null;
    for (const side of hand === 'both' ? armSides : [hand]) {
      const arm = arms[side];
      const wrist = arm[2];
      const contact = ball.clone();
      if (spread) contact.addScaledVector(spread, side === 'left' ? 1 : -1);
      const target = wrist.getWorldPosition(new THREE.Vector3()).add(contact).sub(socket(side));
      this.reachArm(side, target, weight, 0.82);
      // Let the hand follow the fitted forearm, with a small correction toward the grip.
      const at = wrist.getWorldPosition(new THREE.Vector3());
      const from = socket(side).sub(at);
      const to = contact.sub(at);
      if (from.lengthSq() < 1e-5 || to.lengthSq() < 1e-5) continue;
      const turn = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
      const world = turn.multiply(wrist.getWorldQuaternion(new THREE.Quaternion()));
      const local = wrist
        .parent!.getWorldQuaternion(new THREE.Quaternion())
        .invert()
        .multiply(world);
      this.preserve(wrist);
      wrist.quaternion.rotateTowards(local, 0.3 * weight);
      wrist.updateWorldMatrix(false, true);
    }
  }

  leftGrip(out: THREE.Vector3) {
    return this.grip('left', out);
  }

  grip(hand: Foot, out: THREE.Vector3) {
    return this.rig!.arms[hand][3].getWorldPosition(out);
  }

  helpGrip(other: FootballCharacter, mirrored: boolean, weight: number) {
    const give = mirrored ? 'right' : 'left';
    const take = mirrored ? 'left' : 'right';
    const wrist = this.rig!.arms[give][2].getWorldPosition(new THREE.Vector3());
    const opposite = other.rig!.arms[take][2].getWorldPosition(new THREE.Vector3());
    const gap = wrist.distanceTo(opposite);
    const fit = weight * (1 - smooth((gap - 0.32) / 0.3));
    const wristClearance = 0.13;
    if (fit <= 0 || gap <= wristClearance) return;
    const close = (gap - wristClearance) / (2 * gap);
    this.reachArm(give, wrist.clone().lerp(opposite, close), fit, 0.38);
    other.reachArm(take, opposite.lerp(wrist, close), fit, 0.38);
  }

  ballRotation(hand: Hands, out: THREE.Quaternion) {
    const arms = this.rig!.arms;
    if (hand !== 'both') {
      arms[hand][3].getWorldQuaternion(out).multiply(gripToBall);
      return;
    }
    const across = arms.right[3]
      .getWorldPosition(new THREE.Vector3())
      .sub(this.leftGrip(new THREE.Vector3()));
    if (across.lengthSq() >= 0.04 ** 2) out.setFromUnitVectors(ballAxis, across.normalize());
  }

  catchBall(hand: Hands, ball: THREE.Vector3, weight: number) {
    const pos = this.rig!.pelvis.getWorldPosition(new THREE.Vector3());
    if (pos.distanceToSquared(ball) <= 1.22 ** 2) this.holdBall(hand, ball, weight);
  }

  /** One of the knees, shoes or hands supports the pose at the end of a fall. */
  supportFall(weight: number) {
    if (weight <= 0 || this.root.position.y > 0.04 || !this.rig) return;
    const at = new THREE.Vector3();
    let low = Infinity;
    for (const side of ['left', 'right'] as const) {
      const leg = this.rig.legs[side];
      low = Math.min(
        low,
        leg[1].getWorldPosition(at).y,
        leg[2].getWorldPosition(at).y,
        this.rig.arms[side][2].getWorldPosition(at).y,
        this.rig.arms[side][3].getWorldPosition(at).y,
      );
    }
    const aboveTurf = low - 0.12 * this.root.scale.y;
    this.root.position.y -= Math.min(0.34, Math.max(0, aboveTurf)) * weight;
  }

  contact(
    other: FootballCharacter,
    area: 'pads' | 'waist' | 'legs',
    weight: number,
    lungeMotion: 'dive' | 'side' | undefined,
    pairedTackle: boolean,
    windup: number,
  ) {
    const diving = lungeMotion === 'dive';
    const reach =
      area === 'legs'
        ? diving && (pairedTackle || windup > 0)
          ? 2.8
          : 1.92
        : lungeMotion === 'side'
          ? 1.8
          : 1.55;
    if (this.root.position.distanceToSquared(other.root.position) > reach ** 2) return;
    const arms = this.rig!.arms;
    const opponent = other.rig!;
    const point = (side: Foot) =>
      (area === 'legs' ? opponent.legs[side][1] : opponent.arms[side][0]).getWorldPosition(
        new THREE.Vector3(),
      );
    const left = point('left');
    const right = point('right');
    const center = left.clone().lerp(right, 0.5);
    if (area === 'waist') center.lerp(opponent.pelvis.getWorldPosition(new THREE.Vector3()), 0.55);
    const near = this.root.position.clone().sub(other.root.position).setY(0).normalize();
    center.addScaledVector(near, other.torsoDepth * (area === 'legs' ? 0.46 : 1));
    if (lungeMotion) {
      // The planted root belongs to the frame. The airborne pose carries the
      // pads toward the contact point before resolving the hands.
      const chest = arms.left[0]
        .getWorldPosition(new THREE.Vector3())
        .lerp(arms.right[0].getWorldPosition(new THREE.Vector3()), 0.5);
      const toward = center.clone().sub(chest).setY(0);
      const joined = pairedTackle || windup > 0;
      const lunge =
        footballContactLunge(toward.length(), lungeMotion, joined) * Math.max(weight, windup);
      const origin = this.root.getWorldPosition(new THREE.Vector3());
      const offset = this.root.worldToLocal(origin.add(toward.normalize().multiplyScalar(lunge)));
      this.model.position.x = offset.x;
      this.model.position.z = offset.z;
      this.model.updateWorldMatrix(false, true);
    }
    const half = left.sub(right).multiplyScalar(area === 'pads' ? 0.35 : 0.4);
    const side =
      arms.left[0]
        .getWorldPosition(new THREE.Vector3())
        .sub(arms.right[0].getWorldPosition(new THREE.Vector3()))
        .dot(half) >= 0
        ? 1
        : -1;
    const maxOffset = diving ? 0.82 : pairedTackle ? 0.66 : 0.56;
    this.reachArm('left', center.clone().addScaledVector(half, side), weight, maxOffset);
    this.reachArm('right', center.addScaledVector(half, -side), weight, maxOffset);
  }

  recolor(color: string) {
    for (const material of this.materials) {
      if (!footballUniformTint.test(material.name)) continue;
      material.color.set(color);
      this.diffuseMaterials.get(material)?.color.set(color);
    }
  }

  dispose() {
    this.head?.dispose();
    this.mixer.dispose();
    for (const material of this.diffuseMaterials.values()) material.dispose();
    const skeletons = new Set<THREE.Skeleton>();
    this.model.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
    });
    for (const skeleton of skeletons) skeleton.dispose();
  }
}

function releaseMeshResources(model: THREE.Object3D, geometry: boolean) {
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (geometry) node.geometry.dispose();
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
      if (geometry)
        for (const value of Object.values(material))
          if (value instanceof THREE.Texture) textures.add(value);
    }
  });
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}

class FootballRoster {
  readonly actors: FootballCharacter[] = [];
  readonly animation: FootballAnimation;
  private disposed = false;
  private model: THREE.Object3D | null = null;
  private faceSource?: THREE.Object3D;
  private heads?: PlayerHeadLibrary;
  private influences: SkinningInfluences = 4;
  private floor = 0;
  private height = 1;
  private batched = true;
  private simplerMaterials = false;
  private lightweightLighting = false;
  private instances?: SkinnedInstanceDraws;
  private unsupportedInstances = false;
  private digits?: THREE.Texture;
  private readonly bound = new THREE.Sphere();

  constructor(
    private readonly group: THREE.Group,
    private readonly player: boolean,
    private readonly labels?: THREE.Texture,
  ) {
    const asset = player ? footballRig : footballOfficialRig;
    this.animation = new FootballAnimation(player ? footballPlayers : footballOfficials);
    const loader = new GLTFLoader();
    const face = player
      ? loader.loadAsync(footballRig.face).catch((error: unknown) => {
          console.warn('Could not load football player face', error);
          return null;
        })
      : null;
    void Promise.all([
      loader.loadAsync(asset.clips),
      loader.loadAsync(asset.model),
      face,
      player ? loadJerseyDigits() : undefined,
    ])
      .then(([{ animations }, { scene }, head, digits]) => {
        if (this.disposed) {
          releaseMeshResources(scene, true);
          if (head) releaseMeshResources(head.scene, true);
          return;
        }
        scene.traverse((node) => {
          if (node.userData.defaultVisible === false) node.visible = false;
        });
        if (this.player) {
          this.faceSource = head?.scene;
          this.heads = new PlayerHeadLibrary('football', this.faceSource);
          if (head) {
            try {
              attachFootballFace(scene, head.scene);
            } catch (error) {
              console.warn('Could not attach football player face', error);
            }
          }
          const hasMorphTracks = animations.some((clip) =>
            clip.tracks.some((track) => track.name.includes('.morphTargetInfluences')),
          );
          prepareFootballUniformTextures(scene);
          prepareFootballPlayerLayers(scene, !hasMorphTracks);
          if (digits) prepareFootballJerseyDigits(scene);
          this.digits = digits;
          repairGetUpForearms(animations, scene);
        }
        this.animation.load(animations);
        const neutrals = new FramePoseMixer(scene);
        neutrals.pose(this.animation.pose(player ? 'idle' : 'official-stand', 0));
        const bounds = modelBounds(scene);
        neutrals.dispose();
        this.floor = bounds.min.y;
        this.height = bounds.max.y - bounds.min.y;
        if (!(this.height > 0) || !Number.isFinite(this.height))
          throw new Error('Empty football rig');
        try {
          prepareFootballBatches(scene, this.player);
        } catch (error) {
          console.warn('Could not batch football meshes', error);
        }
        this.influences = safeSkinningInfluences(scene, footballSkinningInfluences);
        if (!this.player) limitModelSkinning(scene, this.influences);
        this.model = scene;
      })
      .catch((error: unknown) => console.error('Could not load football rigged characters', error));
  }

  prepare(heights: readonly number[], colors?: readonly string[]) {
    if (!this.model) return false;
    while (this.actors.length < heights.length) {
      const i = this.actors.length;
      const actor = new FootballCharacter(
        this.model,
        this.floor,
        this.player,
        this.influences,
        this.digits,
        this.labels,
        this.heads,
      );
      actor.root.scale.setScalar(heights[i] / this.height);
      actor.setBatched(this.batched);
      actor.setMaterials(this.simplerMaterials, this.lightweightLighting);
      if (colors) actor.recolor(colors[i]);
      this.actors.push(actor);
      this.group.add(actor.root);
    }
    return true;
  }

  setHeights(heights: number[]) {
    this.actors.forEach((actor, i) => actor.root.scale.setScalar(heights[i] / this.height));
  }

  setBatched(on: boolean) {
    this.batched = on;
    for (const actor of this.actors) actor.setBatched(on);
  }

  setMaterials(simplerMaterials: boolean, lightweightLighting: boolean) {
    if (
      this.simplerMaterials !== simplerMaterials ||
      this.lightweightLighting !== lightweightLighting
    ) {
      this.instances?.dispose();
      this.instances = undefined;
      this.unsupportedInstances = false;
    }
    this.simplerMaterials = simplerMaterials;
    this.lightweightLighting = lightweightLighting;
    for (const actor of this.actors) actor.setMaterials(simplerMaterials, lightweightLighting);
  }

  cull(frustum: THREE.Frustum | null) {
    for (const { root, model } of this.actors) {
      if (!frustum) {
        model.visible = true;
        continue;
      }
      const height = root.scale.y * this.height;
      this.bound.center.copy(root.position).y += height * 0.5;
      // Pad for outstretched limbs, diving clips, root fitting, and short contact shadows.
      this.bound.radius = Math.max(2.45, height * 1.22);
      model.visible = frustum.intersectsSphere(this.bound);
    }
  }

  shareDraws(enabled: boolean) {
    for (const actor of this.actors) actor.head?.sync(actor.canShareDraws);
    if (!enabled || this.unsupportedInstances) {
      this.instances?.hide();
      return;
    }
    const onscreen = this.actors.filter(
      (actor) => actor.canShareDraws && (!actor.head || actor.head.ready),
    );
    if (onscreen.length < 2) {
      this.instances?.hide();
      return;
    }
    if (!this.instances) {
      const create = () =>
        SkinnedInstanceDraws.create(
          this.group,
          onscreen[0],
          this.player ? 22 : 7,
          'football-shared-player-draws',
          this.influences,
        );
      const head = onscreen[0].head;
      this.instances = head ? head.withoutFallback(create) : create();
      this.unsupportedInstances = !this.instances;
    }
    this.instances?.draw(onscreen);
  }

  dispose() {
    this.disposed = true;
    this.instances?.dispose();
    this.instances = undefined;
    this.setMaterials(false, false);
    for (const actor of this.actors) actor.dispose();
    this.heads?.dispose();
    if (this.faceSource) releaseMeshResources(this.faceSource, true);
    if (this.model && this.player) releaseMeshResources(this.model, !this.actors.length);
    else if (this.model && !this.actors.length) releaseMeshResources(this.model, true);
  }
}

function contactCue(move: Move, cursor: number) {
  if (move === 'block-engage' || move === 'block-drive')
    return { area: 'pads' as const, weight: 0.8 };
  if (move === 'pass-block-drive' || move === 'pass-block-yield')
    return { area: 'pads' as const, weight: 0.45 };
  if (move === 'pass-block-fit' || move === 'pass-rush-fit')
    return {
      area: 'pads' as const,
      weight: 0.45 * smooth((cursor - PASS_BLOCK_STRIKE.contact + 3) / 3),
    };
  if (move !== 'block-cut' && move !== 'pancake' && !move.startsWith('tackle-')) return;
  const cue = (MOVES[move] as MoveDef).markers?.contact;
  if (cue === undefined) return;
  const weight = smooth((cursor - (cue - 5)) / 5) * (1 - smooth((cursor - cue - 6) / 13));
  const area =
    move === 'tackle-dive' || move === 'block-cut'
      ? 'legs'
      : move === 'tackle-wrap' || move === 'tackle-behind' || move === 'tackle-strip'
        ? 'waist'
        : 'pads';
  return { area, weight } as const;
}

function poseConstraints(
  layers: PoseLayer[],
  player: PlayerFrame<Move>,
  tick: number,
  history?: FootballFootHistory,
) {
  return layers.flatMap((layer) => {
    if (layer.weight <= 0) return [];
    const at = layer.at ?? tick;
    const pose = layer.at === undefined ? player : history?.(at, player.slot);
    if (
      !pose ||
      pose.id !== player.id ||
      pose.move !== layer.from ||
      pose.instance !== layer.instance ||
      pose.dir !== layer.dir
    )
      return [];
    return [{ pose, at, cursor: layer.cursor, weight: layer.weight }];
  });
}

/** Recovery keeps the relative position that the last paired frame landed in. */
function tackleRecoveryFit(
  p: PlayerFrame<Move>,
  cursor: number,
  history: FootballFootHistory,
  show: (slot: number) => PlayerFrame<Move> | undefined,
  bodyScale: (slot: number) => number,
) {
  const rising = p.move === 'get-up';
  const lead = rising ? history(p.since - 1, p.slot) : p;
  if (!lead?.move.startsWith('tackle-') || lead.partner === undefined || lead.partner < 0) return;
  const on = show(lead.partner);
  if (!on || on.id === lead.id) return;
  const otherRising = on.move === 'get-up' || on.move === 'helped-up';
  if (!rising && !otherRising) return;
  const end = Math.min(rising ? p.since : Infinity, otherRising ? on.since : Infinity) - 1;
  const lastLead = history(end, p.slot);
  const lastOn = history(end, on.slot);
  if (
    !lastLead ||
    !lastOn ||
    lastLead.id !== p.id ||
    lastOn.id !== on.id ||
    lastLead.partner !== on.slot ||
    lastOn.partner !== p.slot ||
    !isTackleReaction(lastOn.move)
  )
    return;
  const origin = history(lastOn.since, p.slot);
  const otherOrigin = history(lastOn.since, on.slot);
  if (!origin || !otherOrigin || origin.instance !== lastLead.instance) return;
  const shift = footballTackleSpacing(
    lastLead,
    { ...lastOn, move: lastOn.move },
    origin,
    otherOrigin,
    lastLead.cursor,
    bodyScale(p.slot),
    bodyScale(on.slot),
    footballDiveTake(lastLead, p.slot, history),
  );
  if (!shift) return;
  const easeOut = rising ? smooth((cursor / MOVES['get-up'].ticks - 0.56) / 0.44) : 0;
  return [shift[0] * (1 - easeOut), shift[1] * (1 - easeOut)] as const;
}

export class FootballPlayers extends BoxPlayers {
  private readonly labels = new JerseyLabels();
  private readonly looks = new Map<string, PlayerAppearance>();
  private readonly rigged = new FootballRoster(this.group, true, this.labels.texture);
  private readonly colors: string[];
  private heights: number[];
  private builds: number[] = [];
  private readonly laces: ReturnType<typeof footballBallLaces>;
  private readonly ballRadius: number;

  constructor(style: BoxStyle) {
    super(style);
    this.colors = [...style.colors];
    this.heights = [...style.heights];
    this.laces = footballBallLaces(style.ball.radius, style.ball.stretch);
    this.ballMesh.add(this.laces);
    this.ballRadius = style.ball.radius;
  }

  override draw<M extends string, S extends string>(
    before: BaseFrame<M, S>,
    now: BaseFrame<M, S>,
    k: number,
    history?: FootballFootHistory,
    visible?: readonly boolean[],
    touchdown?: TouchdownMark,
    gripHistory?: FootballGripHistory,
  ) {
    super.draw(before, now, k);
    const tick = mix(before.tick, now.tick, k);
    const sameBall = before.ball.segment === now.ball.segment;
    const ball = (sameBall && k < 1 ? before.ball : now.ball) as FootballFrame['ball'];
    const frame = (k < 1 ? before : now) as BaseFrame<M, S> &
      Partial<Pick<FootballFrame, 'attack' | 'eligible' | 'kind' | 'phase' | 'grapple'>>;
    const facing = frame.players[ball.holder]?.facing ?? (frame.attack === -1 ? Math.PI : 0);
    const onTee =
      ball.state === 'dead' &&
      (frame.phase === 'huddle' || frame.phase === 'set') &&
      (frame.kind === 'kickoff' || frame.kind === 'onside');
    footballBallRotation(
      this.ballMesh.quaternion,
      before.ball as FootballFrame['ball'],
      now.ball as FootballFrame['ball'],
      tick,
      k,
      facing,
      onTee,
    );
    const wasReady = this.rigged.actors.length > 0;
    if (!this.rigged.prepare(this.heights, this.colors)) {
      for (const p of now.players) super.body(p.slot).visible = visible?.[p.slot] ?? true;
      return;
    }
    if (!wasReady) this.rigged.actors.forEach((actor, i) => actor.setBuild(this.builds[i] ?? 0));
    const stance = (at: typeof frame, slot: number) =>
      footballStance(at.kind, at.eligible, at.ball.holder, at.ball.anchor, slot);
    const frameAt: FootballFootHistory = (at, slot) =>
      at === before.tick
        ? (before.players[slot] as PlayerFrame<Move> | undefined)
        : at === now.tick
          ? (now.players[slot] as PlayerFrame<Move> | undefined)
          : history?.(at, slot);
    const frames: {
      p: PlayerFrame<Move>;
      cursor: number;
      weight: number;
      carryWeight: number;
      constraints: ReturnType<typeof poseConstraints>;
    }[] = [];
    for (const p of now.players) {
      const player = this.rigged.actors[p.slot];
      const box = super.body(p.slot);
      box.visible = false;
      player.root.visible = visible?.[p.slot] ?? true;
      if (!player.root.visible) continue;
      const a = before.players[p.slot] ?? p;
      const { shown, cursor, velocity } = drawMotion(a.id === p.id ? a : p, p, tick, k);
      const motion = shown as PlayerFrame<string> as PlayerFrame<Move>;
      player.setIdentity(shown.id, this.looks.get(shown.id));
      this.labels.set(player.jerseyPrint, shown.id, shown.number);
      player.root.position.copy(box.position);
      player.root.rotation.y = box.rotation.y;
      const read: MotionHistory = (at) => {
        if (at === before.tick) return { ...a, stance: stance(before as typeof frame, p.slot) };
        if (at === now.tick) return { ...p, stance: stance(now as typeof frame, p.slot) };
        return history?.(at, p.slot);
      };
      const reaction = touchdown?.reactions[p.slot];
      const animation = this.rigged.animation;
      const grapple =
        frame.grapple?.slot === p.slot || frame.grapple?.lead === p.slot
          ? frame.grapple
          : undefined;
      const keepFeet = !grapple
        ? 0
        : grapple.fallAt === undefined
          ? 1
          : 1 - smooth((tick - grapple.fallAt) / MOVES[motion.move].blendIn);
      const { parts, layers, carryWeight } = animation.samples(
        shown,
        p.id,
        cursor,
        velocity,
        tick,
        read,
        stance(frame, p.slot),
        {
          slot: p.slot,
          at: frameAt,
          grapple: keepFeet,
          stature: player.root.scale.y * METRES_PER_YARD,
        },
      );
      if (reaction) {
        for (const part of parts) part.weight *= 1 - reaction.weight;
        const action = footballPlayers.moves[reaction.motion];
        const elapsed = Math.min(action.ticks, reaction.time * TICK_HZ);
        for (const part of animation.pose(reaction.motion, elapsed))
          parts.push({ ...part, weight: part.weight * reaction.weight });
      }
      player.pose(parts);
      if (touchdown?.carry === p.slot) {
        player.carry(animation.carry(true), true, 1);
        player.leftGrip(this.ballMesh.position);
        player.ballRotation('left', this.ballMesh.quaternion);
      }
      const constraints = poseConstraints(layers, motion, tick, history);
      if (history && player.root.position.y <= 0.04) {
        const feet = new Map<Foot, { target: THREE.Vector3; weight: number }>();
        for (const entry of constraints) {
          for (const plant of footballFootTargets(
            frameAt,
            entry.pose,
            p.slot,
            entry.cursor,
            entry.at,
            player.root.scale.y,
          )) {
            const amount = entry.weight * plant.weight;
            if (amount <= 0) continue;
            const foot = feet.get(plant.foot);
            if (!foot) feet.set(plant.foot, { target: plant.target, weight: amount });
            else {
              foot.weight += amount;
              foot.target.lerp(plant.target, amount / foot.weight);
            }
          }
        }
        for (const [side, { target, weight }] of feet) player.plantFoot(side, target, weight);
      }
      frames[p.slot] = { p: motion, cursor, weight: layers[0].weight, carryWeight, constraints };
    }
    const released = !touchdown && this.releasedGrip(tick, before, now, ball, gripHistory);
    const publishedPose = (slot: number) => frames[slot]?.p;
    const bodyScale = (slot: number) => this.rigged.actors[slot].root.scale.y;
    for (const entry of frames) {
      if (!entry) continue;
      const { p, cursor, weight, carryWeight, constraints } = entry;
      const player = this.rigged.actors[p.slot];
      if (p.move === 'help-up') {
        const other = frames[p.partner];
        if (other?.p.move === 'helped-up' && other.p.partner === p.slot) {
          const def = MOVES['help-up'];
          const contact = def.markers!.contact!;
          const ease = def.blendIn;
          const grip =
            smooth((cursor - contact + ease) / ease) *
            (1 - smooth((cursor - contact - ease) / ease));
          if (grip > 0)
            player.helpGrip(
              this.rigged.actors[p.partner],
              p.dir < 0,
              grip * Math.min(weight, other.weight),
            );
        }
      }
      if (p.move === 'tackle-dive' && frame.grapple?.lead === p.slot) {
        const other = frame.players[frame.grapple.slot];
        const fade = MOVES['tackle-dive'].blendIn;
        const inHold =
          frame.grapple.fallAt === undefined ? 1 : 1 - smooth((tick - frame.grapple.fallAt) / fade);
        player.supportFall(inHold * smooth((tick - other.since) / fade));
      }
      if (!touchdown && kickMoves.has(p.move)) {
        const strike = (MOVES[p.move] as MoveDef).markers!.contact!;
        const approach = smooth((cursor - strike + 5) / 5);
        const release = 1 - smooth((cursor - strike) / 3);
        const contact =
          ball.state === 'kick' && ball.spin
            ? ball.spin.since === now.tick
              ? now.ball
              : ball.spin.since === before.tick
                ? before.ball
                : gripHistory?.(ball.spin.since)
            : cursor <= strike
              ? ball
              : undefined;
        if (contact && approach * release > 0)
          player.strikeBall(
            contact,
            this.ballRadius,
            approach * release * weight,
            p.move === 'punt',
          );
      }
      const recoveryFit = tackleRecoveryFit(p, cursor, frameAt, publishedPose, bodyScale);
      if (recoveryFit) {
        player.root.position.x += recoveryFit[0];
        player.root.position.z += recoveryFit[1];
      }
      for (const { pose, cursor, weight } of recoveryFit ? [] : constraints) {
        const slot = pose.partner;
        if (slot === undefined || slot < 0 || !pose.move.startsWith('tackle-')) continue;
        const receiver = frames[slot]?.constraints.find(
          (role) =>
            role.pose.partner === p.slot &&
            isTackleReaction(role.pose.move) &&
            TACKLE_REACTIONS[role.pose.move] === pose.move,
        );
        if (!receiver || !isTackleReaction(receiver.pose.move)) continue;
        const origin = frameAt(receiver.pose.since, p.slot);
        const otherOrigin = frameAt(receiver.pose.since, slot);
        if (!origin || !otherOrigin || origin.instance !== pose.instance) continue;
        const shift = footballTackleSpacing(
          pose,
          { ...receiver.pose, move: receiver.pose.move },
          origin,
          otherOrigin,
          cursor,
          player.root.scale.y,
          this.rigged.actors[slot].root.scale.y,
          footballDiveTake(pose, p.slot, frameAt),
        );
        if (!shift) continue;
        const part = Math.min(weight, receiver.weight);
        player.root.position.x += shift[0] * part;
        player.root.position.z += shift[1] * part;
      }
      for (const contact of constraints) {
        const { partner, move } = contact.pose;
        if (partner === undefined || !frames[partner]) continue;
        const bodyContact = contactCue(move, contact.cursor);
        if (bodyContact) {
          const reaction = frames[partner]?.p;
          const paired =
            !!reaction &&
            reaction.partner === p.slot &&
            isTackleReaction(reaction.move) &&
            TACKLE_REACTIONS[reaction.move] === move;
          const holding = frame.grapple?.lead === p.slot && frame.grapple.fallAt === undefined;
          const windup =
            move === 'tackle-dive' && contact.cursor <= MOVES['tackle-dive'].markers!.contact!
              ? footballDiveWindup(contact.cursor) * contact.weight
              : 0;
          const grip = paired
            ? footballPairedContact(
                contact.pose,
                contact.cursor,
                holding,
                footballDiveTake(contact.pose, p.slot, frameAt),
              )
            : bodyContact.weight;
          if (grip > 0 || windup > 0)
            player.contact(
              this.rigged.actors[partner],
              bodyContact.area,
              grip * contact.weight,
              move === 'tackle-dive' ? 'dive' : move === 'tackle-side' ? 'side' : undefined,
              paired,
              windup,
            );
        }
        if (move === 'handoff-take' && ball.holder === partner)
          player.catchBall(
            'both',
            this.ballMesh.position,
            contact.weight * smooth((contact.cursor - 3) / 4),
          );
      }
      const landing = constraints.reduce((amount, { pose, cursor, weight }) => {
        const move = pose.move;
        const fall =
          (isTackleReaction(move) && move !== 'shoved-out') ||
          (move.startsWith('tackle-') && !tackleEndsStanding(move, pose.id, pose.instance));
        return fall ? amount + footballTackleLanding(move, cursor) * weight : amount;
      }, 0);
      player.supportFall(landing);
      if (touchdown) continue;
      const hand = ball.holder === p.slot ? ballHand(ball.anchor) : undefined;
      if (hand) {
        if (p.move === 'punt' && cursor >= MOVES.punt.markers!.release!) continue;
        if (p.move === 'helped-up' && ball.state === 'dead') {
          const def = MOVES['helped-up'];
          const holding = p.dir < 0 ? 'right' : 'left';
          const release = smooth((cursor - def.ticks + def.blendIn) / def.blendIn);
          const grip = weight * (1 - release);
          const hold = smooth((cursor - def.markers!.contact!) / def.blendIn);
          player.carry(
            this.rigged.animation.carry(holding === 'left'),
            holding === 'left',
            hold * grip,
          );
          this.ballMesh.position.lerp(player.grip(holding, new THREE.Vector3()), grip);
          player.ballRotation(holding, otherBallGrip);
          this.ballMesh.quaternion.slerp(otherBallGrip, grip);
          if (release > 0) {
            player.holdBall('right', this.ballMesh.position, release);
            player.ballRotation('right', otherBallGrip);
            this.ballMesh.quaternion.slerp(otherBallGrip, release);
          }
          continue;
        }
        if (ball.anchor === 'one-hand' && p.dir < 0) {
          // A left-sided catch begins at its mirrored contact point. The worker then brings
          // the ball through the carrier's body toward the grip named by the published anchor.
          const facing = -player.root.rotation.y;
          const { x, z } = this.ballMesh.position;
          const right =
            (z - player.root.position.z) * Math.cos(facing) -
            (x - player.root.position.x) * Math.sin(facing);
          const split = smooth((right + 0.15) / 0.3);
          if (split < 1) player.holdBall('left', this.ballMesh.position, 1 - split);
          if (split > 0) player.holdBall('right', this.ballMesh.position, split);
          player.ballRotation('left', this.ballMesh.quaternion);
          if (split > 0) {
            player.ballRotation('right', otherBallGrip);
            this.ballMesh.quaternion.slerp(otherBallGrip, split);
          }
          continue;
        }
        if (hand !== 'both' && carryWeight > 0)
          player.carry(this.rigged.animation.carry(hand === 'left'), hand === 'left', carryWeight);
        player.holdBall(hand, this.ballMesh.position);
        if (
          ball.anchor !== 'snap-ground' &&
          ball.anchor !== 'hold-spot' &&
          ball.anchor !== 'ground-cover'
        )
          player.ballRotation(hand, this.ballMesh.quaternion);
      } else if (released && p.slot === released.holder && p.move !== 'punt') {
        player.holdBall(released.hand, released.at, released.weight);
      } else if (p.move === 'take-snap' && frames[ball.holder]?.p.move === 'snap') {
        // Under center the next carrier closes both hands before ownership changes.
        const secure = MOVES['take-snap'].markers!.secure!;
        player.catchBall('both', this.ballMesh.position, weight * smooth(cursor / secure));
      } else if (ball.holder < 0) {
        const hands = footballCatchHands(p.move, p.dir, ball.state);
        const secure = (MOVES[p.move] as MoveDef).markers?.secure;
        if (!hands || !secure) continue;
        player.catchBall(
          hands,
          this.ballMesh.position,
          weight * smooth((cursor - Math.max(0, secure - 6)) / Math.min(6, secure)),
        );
      }
    }
  }

  private releasedGrip<M extends string, S extends string>(
    tick: number,
    before: BaseFrame<M, S>,
    now: BaseFrame<M, S>,
    ball: BaseFrame<string, string>['ball'],
    history?: FootballGripHistory,
  ) {
    if (ball.state === 'dead') return;
    // The ball switches segments at release. Let the hand ease out from the last attached
    // point as the authored follow-through takes over, without reaching after the flight.
    const newest = ball === now.ball ? now.tick : before.tick;
    for (let at = newest - 1; at >= newest - RELEASE_BLEND_TICKS; at--) {
      const prior = at === before.tick ? before.ball : history?.(at);
      if (!prior) return;
      if (prior.segment === ball.segment) continue;
      const hand = ballHand(prior.anchor);
      if (prior.holder < 0 || prior.holder === ball.holder || !hand) return;
      const weight = 1 - smooth((Math.max(tick, newest) - at - 1) / RELEASE_BLEND_TICKS);
      const next = at + 1;
      const contact =
        next === now.tick ? now.ball : next === before.tick ? before.ball : history?.(next);
      const point = contact?.segment === ball.segment ? contact : prior;
      return {
        holder: prior.holder,
        hand,
        weight,
        at: new THREE.Vector3(point.x, point.y, point.z),
      };
    }
  }

  showGameBall(visible: boolean) {
    this.showBall(visible);
  }

  setBatched(on: boolean) {
    this.rigged.setBatched(on);
  }

  setMaterials(simplerMaterials: boolean, lightweightLighting: boolean) {
    this.rigged.setMaterials(simplerMaterials, lightweightLighting);
  }

  cull(frustum: THREE.Frustum | null) {
    this.rigged.cull(frustum);
  }

  shareDraws(enabled: boolean) {
    this.rigged.shareDraws(enabled);
  }

  override body(slot: number) {
    return this.rigged.actors[slot]?.root ?? super.body(slot);
  }

  override recolor(colors: string[]) {
    super.recolor(colors);
    colors.forEach((color, i) => {
      this.colors[i] = color;
      this.rigged.actors[i]?.recolor(color);
    });
  }

  override setHeights(heights: number[]) {
    this.heights = [...heights];
    this.rigged.setHeights(heights);
    super.setHeights(heights);
  }

  setBuilds(heights: number[], builds: number[]) {
    this.builds = builds;
    this.setHeights(heights);
    this.rigged.actors.forEach((actor, i) => actor.setBuild(builds[i]));
  }

  profiles(players: readonly (JerseyProfile & { appearance?: PlayerAppearance })[]) {
    this.labels.add(players);
    for (const p of players) {
      if (p.appearance) this.looks.set(p.id, p.appearance);
      else this.looks.delete(p.id);
    }
  }

  dispose() {
    this.rigged.dispose();
    this.labels.dispose();
    this.laces.geometry.dispose();
    this.laces.material.dispose();
  }
}

export class FootballOfficials {
  readonly group = new THREE.Group();
  private readonly boxes: BoxOfficials;
  private readonly rigged = new FootballRoster(this.group, false);
  private readonly release = new THREE.Vector3();
  private hasRelease = false;

  constructor(
    perMeter: number,
    private readonly height: number,
  ) {
    this.boxes = new BoxOfficials(perMeter, height);
    this.group.add(this.boxes.group);
  }

  draw<M extends string>(
    before: readonly OfficialFrame<M>[],
    now: readonly OfficialFrame<M>[],
    k: number,
    tick: number,
    tossSeconds?: number,
    history?: FootballOfficialHistory,
  ) {
    if (tossSeconds === undefined) this.hasRelease = false;
    if (!this.rigged.prepare(now.map(() => this.height))) {
      this.boxes.draw(before, now, k);
      return;
    }
    this.boxes.group.visible = false;
    this.rigged.actors.forEach((actor, i) => {
      const b = now[i];
      actor.root.visible = !!b;
      if (!b) return;
      if (i === 0 && tossSeconds !== undefined) {
        actor.root.position.set(b.x, 0, b.z);
        actor.root.rotation.y = -b.facing;
        if (tossSeconds >= COIN_RELEASE_SECONDS && !this.hasRelease) {
          actor.pose(this.rigged.animation.pose('coin-toss', COIN_RELEASE_SECONDS * TICK_HZ));
          this.hasRelease = actor.coinHand(this.release);
        }
        actor.pose(
          this.rigged.animation.pose(
            'coin-toss',
            Math.min(tossSeconds, COIN_TOSS_SECONDS) * TICK_HZ,
          ),
        );
        return;
      }
      const a = before[i] ?? b;
      const { shown, cursor, velocity } = drawMotion(a, b, tick, k);
      const beforeTick = Math.floor(tick - k + 1e-6);
      const read = (at: number) =>
        history?.(at, i) ?? (at === beforeTick ? a : at === beforeTick + 1 ? b : undefined);
      const { parts, layers } = this.rigged.animation.samples(
        shown,
        `official-${i}`,
        cursor,
        velocity,
        tick,
        read,
      );
      actor.pose(parts);
      actor.root.position.set(mix(a.x, b.x, k), 0, mix(a.z, b.z, k));
      const facing = mixAngle(a.facing, b.facing, k);
      let correction = 0;
      for (const layer of layers) {
        const source = layer.at === undefined ? shown : read(layer.at);
        if (source?.aim === null || source?.aim === undefined || source.move !== layer.from)
          continue;
        const def = (footballOfficials.moves as Readonly<Record<string, MoveDef>>)[layer.from];
        const signal = clamp(layer.cursor / 10) * clamp((def.ticks - layer.cursor) / 12);
        // Pointing and throwing have different authored arm directions at the gesture cue.
        const armAngle = layer.dir * (layer.from === 'signal-first-down' ? 1.253 : 0.334);
        correction += (mixAngle(facing, source.aim - armAngle, signal) - facing) * layer.weight;
      }
      actor.root.rotation.y = -facing - correction;
    });
  }

  coinPosition(out: THREE.Vector3, released: boolean) {
    if (released && this.hasRelease) {
      out.copy(this.release);
      return true;
    }
    return this.rigged.actors[0]?.coinHand(out) ?? false;
  }

  setBatched(on: boolean) {
    this.rigged.setBatched(on);
  }

  setLighting(lightweightLighting: boolean) {
    this.rigged.setMaterials(false, lightweightLighting);
  }

  cull(frustum: THREE.Frustum | null) {
    this.rigged.cull(frustum);
  }

  shareDraws(enabled: boolean) {
    this.rigged.shareDraws(enabled);
  }

  dispose() {
    this.rigged.dispose();
  }
}
