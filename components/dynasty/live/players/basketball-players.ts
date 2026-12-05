import * as THREE from 'three';
import { bindJersey, cleanBasketballJersey, loadJerseyDigits } from './jersey-numbers';
import { JerseyLabels, jerseyPrint, type JerseyProfile } from './jersey-labels';
import { BasketballFinishBank } from './basketball-finish-bank';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type {
  BallFrame,
  BaseFrame,
  Blend,
  MoveDef,
  PlayerFrame,
} from '../../../../lib/dynasty/live/core';
import { clipTime, localVelocity, pickClip } from '../../../../lib/dynasty/live/clips';
import {
  ANCHORS,
  AVERAGE_HEIGHT,
  COURT,
  dribbleBeat,
  freeThrowBounceAt,
  GRAVITY,
  HOOPS_MOVES,
  HOOP_X,
  type HoopsFrame,
  type HoopsPlayerFrame,
} from '../../../../lib/dynasty/live/hoops';
import { liftAt, toLocal } from '../../../../lib/dynasty/live/hoops-run';
import {
  chooseFinishTake,
  dunkFamily,
  layupFamily,
} from '../../../../lib/dynasty/live/hoops-finish';
import { BoxPlayers, type BoxStyle } from '../box-players';
import {
  aroundTheBack,
  backTransferPocket,
  dribbleSpinYaw,
  firstDribbleGrip,
  transferArmBlend,
  transferGrip,
  transferLane,
  type DribbleView,
} from '../basketball-dribble';
import { fitLimb, type Chain, type GripChain } from './fit-limb';
import {
  basketballCutExitFoot,
  basketballCutFootTargets,
  basketballCutLoad,
  basketballCutMoves,
  basketballDenyRightWeight,
  basketballFootTargets,
  basketballFreeThrowWalkSample,
  basketballLocomotionSamples,
  basketballSlideWeights,
  basketballStepWeight,
  basketballTravelAngles,
} from './basketball-footwork';
import {
  basketballDriveLean,
  basketballDriveRecovery,
  isDriveMove,
} from './basketball-drive-contact';
import { gaitSample, gaitTransitionFeet, type GaitView } from './basketball-gait';
import { smooth, type FootHistory } from '../../../../lib/dynasty/live/pose-history';
import {
  basketballPoseLayers,
  type BasketballPoseHistory,
  type PoseLayer,
} from './basketball-pose-blend';
import { FramePoseMixer, modelBounds } from './frame-pose-mixer';
import { ActorHead } from './actor-head';
import { PlayerHeadLibrary } from './player-head';
import {
  basketballTones,
  resolveAppearance,
  type PlayerAppearance,
} from '../../../../lib/dynasty/player-appearance';
import {
  basketballStyleIndex,
  generateBasketballStyles,
  type BasketballStyle,
  type BasketballStylePreview,
  type BasketballStyles,
} from '../../../../lib/dynasty/hoops/player-styles';
import { leanShape, prepareBasketballSkin, thickShape } from './basketball-player-model';
import { SkinnedInstanceDraws } from './skinned-instance-draws';
import {
  basketballSkinningInfluences,
  limitModelSkinning,
  safeSkinningInfluences,
  type SkinningInfluences,
} from './skinning-influences';
import {
  basketballBinding as binding,
  basketballClipSources,
  basketballDribble,
  basketballFinishById,
  basketballFinishPhases,
  basketballFreeThrowWalk,
  basketballLineup,
  basketballPhases,
  basketballRig,
  basketballSameHandMoves,
  basketballStyleMoves,
  mirroredBasketballClip,
  type Phase,
} from './basketball-binding';

const defs: Readonly<Record<string, MoveDef>> = HOOPS_MOVES;
const styleForMove = new Map<string, BasketballStyle>();
for (const [style, moves] of Object.entries(basketballStyleMoves))
  for (const move of moves) styleForMove.set(move, style as BasketballStyle);
const styleIndices = (styles: BasketballStyles) =>
  Object.fromEntries(
    (Object.keys(styles) as BasketballStyle[]).map((key) => [
      key,
      basketballStyleIndex(key, styles[key]),
    ]),
  ) as Record<BasketballStyle, number>;
type StyleIndices = ReturnType<typeof styleIndices>;
const defaultStyleIndices = styleIndices(generateBasketballStyles('default'));
const catchFinishes = [...basketballFinishById.values()].filter(
  (take) => take.move === 'putback' || take.move === 'dunk-alley-oop',
);
const ripSweepTicks = defs['rip-through'].ball!.at(-1)![0];
const mix = THREE.MathUtils.lerp;

type Sample = {
  clip: string;
  tick: number;
  length: number;
  weight: number;
  mirror?: boolean;
  finish?: boolean;
};

export function freeThrowBounce(style: number, cursor: number) {
  const bounce = freeThrowBounceAt(style, cursor);
  if (!bounce) return 0;
  const [push, gather] = bounce;
  const phase = (cursor - push) / (gather - push);
  // The floor reverses the ball's vertical velocity at the middle of the bounce.
  return 1 - (1 - Math.min(phase, 1 - phase) * 2) ** 2;
}
type RenderPlayer = PlayerFrame<string> &
  Partial<
    Pick<HoopsPlayerFrame, 'cut' | 'dribble' | 'driveReaction' | 'finishVariant' | 'finishHand'>
  > &
  DribbleView &
  GaitView;
type Dribble = Omit<NonNullable<HoopsPlayerFrame['dribble']>, 'transfer'> & {
  transfer?: DribbleView['transfer'];
  entry: boolean;
};

type DribbleRecipe = (typeof basketballDribble)[keyof typeof basketballDribble][number];

function bounceClock(recipe: DribbleRecipe, bounce: Dribble, age: number, duration: number) {
  const floor = Math.max(1, bounce.floor);
  const receive = recipe.receive < recipe.floor ? recipe.receive + duration : recipe.receive;
  const at =
    age <= floor
      ? mix(recipe.push, recipe.floor, THREE.MathUtils.clamp(age / floor, 0, 1))
      : mix(
          recipe.floor,
          receive,
          THREE.MathUtils.clamp((age - floor) / Math.max(1, bounce.period - floor), 0, 1),
        );
  return at > duration ? at - duration : at;
}

/** Weight of the sending and receiving reaches for a hand transfer. */
function dribbleContactWeight(bounce: Dribble, tick: number) {
  const age = tick - bounce.push;
  const receive = Math.max(1, Math.min(6, (bounce.period - bounce.floor) * 0.47));
  const push = 1 - smooth(age / 4);
  return Math.max(push, smooth((age - (bounce.period - receive)) / receive));
}

function handBasis(fingers: THREE.Vector3, palm: THREE.Vector3) {
  const across = new THREE.Vector3().crossVectors(fingers, palm).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      fingers,
      new THREE.Vector3().crossVectors(across, fingers),
      across,
    ),
  );
}

const gripElbowAngle = Math.PI / 3;
const maxDribbleDip = 0.19;

const guardMove = new Set(['slide', 'stance-defense', 'stance-deny', 'post-front']);
const guardTravel = new Set([...guardMove, 'backpedal', 'close-out']);
const gaitMove = new Set(['walk', 'jog', 'run', 'sprint', 'backpedal', 'jog-back']);
const dribbleTorso = /^(?:LowerSpine|UpperSpine)$/;
const dribbleOnly = new Set([
  'dribble-protect',
  'crossover',
  'between-legs',
  'behind-back',
  'hesitation',
  'in-and-out',
  'retreat-dribble',
  'step-back',
  'spin-move',
  'size-up',
]);
const loopOverlap = new Map([
  ['walk:0', 0.17],
  [basketballFreeThrowWalk, 0.12],
  ['walk-to-bench:0', 0.17],
  ['2csIrV', 0.5],
  ['3mZiqI', 0.2],
]);
const standingSample = (tick: number, weight: number): Sample => ({
  clip: '3mZiqI',
  tick: 67 - Math.abs((tick % 134) - 67),
  length: 67,
  weight,
});

function footworkSamples(
  sample: Sample,
  move: string,
  velocity: readonly [number, number],
  tick: number,
): Sample[] {
  if (isDriveMove(move)) {
    const recovery = basketballDriveRecovery(move, sample.tick, velocity, !!sample.mirror);
    if (!recovery.recovering) return [sample];
    const result = [{ ...sample, weight: sample.weight * (1 - recovery.recovering) }];
    if (recovery.forward > 0) {
      const steps = basketballLocomotionSamples(
        'run',
        recovery.runPhase * defs.run.ticks,
        velocity,
      )!;
      for (const step of steps)
        result.push({ ...step, weight: step.weight * sample.weight * recovery.forward });
    }
    if (recovery.sideways > 0)
      result.push({
        clip: binding.moves.slide.clips[0],
        tick: (recovery.slidePhase % 1) * defs.slide.ticks,
        length: defs.slide.ticks,
        mirror: recovery.slideMirror,
        weight: sample.weight * recovery.sideways,
      });
    if (recovery.backward > 0)
      result.push({
        clip: binding.moves.backpedal.clips[0],
        tick: (recovery.backPhase % 1) * defs.backpedal.ticks,
        length: defs.backpedal.ticks,
        weight: sample.weight * recovery.backward,
      });
    return result;
  }
  if (move !== 'slide') {
    const step = basketballStepWeight(move, velocity);
    return step >= 1
      ? [sample]
      : [
          { ...sample, weight: sample.weight * step },
          standingSample(tick, sample.weight * (1 - step)),
        ];
  }
  const { sideways, back, ready } = basketballSlideWeights(velocity);
  return [
    { ...sample, weight: sample.weight * sideways },
    {
      clip: binding.moves.backpedal.clips[0],
      tick: sample.tick,
      length: sample.length,
      weight: sample.weight * back,
    },
    standingSample(tick, sample.weight * ready),
  ];
}

function defensiveBrace(
  player: RenderPlayer,
  layers: readonly PoseLayer[],
  before: readonly RenderPlayer[],
  now: readonly RenderPlayer[],
  k: number,
) {
  const prior = before[player.slot] ?? player;
  if (mix(prior.y, player.y, k) > 0.04) return 0;
  const moving = layers.reduce(
    (sum, layer) => sum + (gaitMove.has(layer.from) || layer.from === 'slide' ? layer.weight : 0),
    0,
  );
  if (!moving) return 0;
  const x = mix(prior.x, player.x, k);
  const z = mix(prior.z, player.z, k);
  let closest = 0.9;
  for (const other of now) {
    if (other.slot === player.slot) continue;
    const past = before[other.slot] ?? other;
    if (mix(past.y, other.y, k) > 0.32) continue;
    closest = Math.min(
      closest,
      Math.hypot(mix(past.x, other.x, k) - x, mix(past.z, other.z, k) - z),
    );
  }
  // Crowd the stride based on space available. Collision impulses can reverse velocity in a tick.
  return 0.38 * moving * smooth((0.9 - closest) / 0.5);
}

function dribblePressure(
  player: RenderPlayer,
  before: readonly RenderPlayer[],
  now: readonly RenderPlayer[],
  k: number,
) {
  const prior = before[player.slot] ?? player;
  const x = mix(prior.x, player.x, k);
  const z = mix(prior.z, player.z, k);
  let closest = 1.65;
  for (const other of now) {
    if (other.slot < 5 === player.slot < 5) continue;
    const past = before[other.slot] ?? other;
    if (mix(past.y, other.y, k) > 0.32) continue;
    const dx = mix(past.x, other.x, k) - x;
    const dz = mix(past.z, other.z, k) - z;
    closest = Math.min(closest, Math.hypot(dx, dz));
  }
  return smooth((1.65 - closest) / 0.95);
}

export function basketballDribbleMirrors(move: string, hand: Side) {
  // The standing shield loop is sourced right-handed. Timed same-hand takes
  // are normalized to a left-hand push, like the first hand of a crossover.
  return dribbleBeat(move) ? hand === 'right' : hand === 'left';
}

function playerTake(
  move: string,
  dir: PoseLayer['dir'],
  instance: number,
  id: string,
  styles: StyleIndices,
  hand?: Side,
) {
  // Both sides of the rip-through start on the same planted feet.
  const clipDir = move === 'rip-through' ? 0 : dir;
  const style = styleForMove.get(move);
  const take = style
    ? { clip: binding.moves[move].clips[styles[style]], mirror: clipDir < 0 }
    : pickClip(binding, move, clipDir, id, instance);
  return take && hand && basketballSameHandMoves.has(move)
    ? { ...take, mirror: basketballDribbleMirrors(move, hand) }
    : take;
}

function dribbleHand(
  source: RenderPlayer | undefined,
  history: FootHistory | undefined,
  slot: number,
) {
  if (!source) return;
  if (source.dribble) return source.dribble.hand;
  const previous = history?.(source.since - 1, slot) as RenderPlayer | undefined;
  return previous?.id === source.id ? previous.dribble?.hand : undefined;
}

function samples(
  player: RenderPlayer,
  layers: readonly PoseLayer[],
  tick: number,
  brace: number,
  controlsBall: boolean,
  readyAge: number | undefined,
  deadBallWalk: boolean,
  styles: StyleIndices,
  finishes: BasketballFinishBank,
  history?: FootHistory,
): Sample[] {
  const result: Sample[] = [];
  for (const layer of layers) {
    const { from: move, dir, instance, cursor, vel } = layer;
    const weight = layer.weight * (1 - brace);
    if (weight <= 0) continue;
    if (readyAge !== undefined && (move === 'idle' || move === 'walk')) {
      result.push({
        clip: binding.moves['free-throw-routine'].clips[styles.freeThrow],
        tick: 7 * smooth(readyAge / 22),
        length: defs['free-throw-routine'].ticks,
        weight,
      });
      continue;
    }
    if (deadBallWalk && move === 'walk') {
      const step = basketballFreeThrowWalkSample(cursor, vel);
      result.push({ ...step, weight: step.weight * weight });
      if (step.weight < 1)
        result.push({
          clip: '1p0MZd',
          tick: tick % 76,
          length: 76,
          weight: (1 - step.weight) * weight,
        });
      continue;
    }
    if (!controlsBall && layer.at === undefined && dribbleOnly.has(move)) {
      result.push({ clip: '1p0MZd', tick: tick % 76, length: 76, weight });
      continue;
    }
    const def = defs[move];
    const locomotion = basketballLocomotionSamples(move, cursor, vel);
    if (locomotion) {
      for (const part of locomotion) result.push({ ...part, weight: weight * part.weight });
    } else {
      let hand: Side | undefined;
      if (basketballSameHandMoves.has(move)) {
        const source =
          layer.at === undefined
            ? player
            : (history?.(layer.at, player.slot) as RenderPlayer | undefined);
        hand = dribbleHand(source, history, player.slot);
      }
      let take = playerTake(move, dir, instance, player.id, styles, hand);
      if (move === 'dive-loose-ball') {
        take = { clip: binding.moves[move].clips[controlsBall ? 1 : 0], mirror: dir < 0 };
      } else if (move === 'high-five' && take) {
        const frame = layer.at === undefined ? player : history?.(layer.at, player.slot);
        const partner =
          frame && 'partner' in frame && typeof frame.partner === 'number'
            ? frame.partner
            : player.partner;
        // Face-to-face players need opposite hands to meet on the same side.
        take = { ...take, mirror: partner >= 0 && player.slot > partner };
      } else if (move === 'get-up' || move === 'on-floor') {
        const frame = layer.at === undefined ? player : history?.(layer.at, player.slot);
        let down = frame && history?.(frame.since - 1, player.slot);
        if (down?.move === 'on-floor') down = history?.(down.since - 1, player.slot);
        const diveDir =
          down?.id === player.id && down.move === 'dive-loose-ball'
            ? down.dir
            : layer.at === undefined && player.blend?.from === 'dive-loose-ball'
              ? player.blend.dir
              : undefined;
        take = {
          clip: binding.moves[move].clips[diveDir === undefined ? 0 : 1],
          mirror: (diveDir ?? 0) < 0,
        };
      }
      if (!take || !def) throw new Error(`Missing basketball binding for ${move}`);
      // Waiting for a free throw uses planted idle takes with staggered breathing.
      const clipTick =
        move === 'lane-wait'
          ? (def.ticks / 2) * (1 - Math.cos((tick / (def.ticks * 3)) * 2 * Math.PI + player.slot))
          : clipTime(def, cursor);
      const source = (layer.at === undefined ? player : history?.(layer.at, player.slot)) as
        | RenderPlayer
        | undefined;
      const finish = source?.finishVariant && basketballFinishById.get(source.finishVariant);
      if (
        finish &&
        finish.move === move &&
        finishes.plays(finish.id, player.id, instance, source!.since)
      ) {
        const hand = source?.finishHand ?? (dir < 0 ? 'left' : 'right');
        result.push({
          clip: finish.id,
          finish: true,
          tick: clipTick,
          length: def.ticks,
          mirror: finish.hand === 'both' ? dir < 0 : hand !== finish.hand,
          weight,
        });
        continue;
      }
      result.push(
        ...footworkSamples(
          {
            ...take,
            tick: clipTick,
            length: def.ticks,
            weight,
          },
          move,
          vel,
          tick,
        ),
      );
    }
  }
  if (brace > 0) result.push(standingSample(tick, brace));
  return result;
}

function packedClip(
  clips: ReadonlyMap<string, THREE.AnimationClip>,
  name: string,
  mirror?: boolean,
) {
  const key = mirror ? mirroredBasketballClip(name) : name;
  const clip = clips.get(key);
  if (!clip) throw new Error(`Missing basketball animation ${key}`);
  return clip;
}

function resolve(sample: Sample, clips: ReadonlyMap<string, THREE.AnimationClip>) {
  // Several locomotion clips are single steps. Ease onto the first pose
  // before the loop clock wraps back to it.
  const overlap = loopOverlap.get(sample.clip) ?? (sample.clip.startsWith('idle:') ? 0.14 : 0);
  const wrap = overlap ? smooth((sample.tick / sample.length - 1 + overlap) / overlap) : 0;
  if (!wrap) return resolveWindow(sample, clips);
  return [
    ...resolveWindow({ ...sample, weight: sample.weight * (1 - wrap) }, clips),
    ...resolveWindow({ ...sample, tick: 0, weight: sample.weight * wrap }, clips),
  ];
}

function resolveWindow(sample: Sample, clips: ReadonlyMap<string, THREE.AnimationClip>) {
  const phases = sample.finish
    ? basketballFinishPhases[sample.clip]
    : basketballPhases[sample.clip];
  if (!phases) {
    const clip = packedClip(clips, sample.clip, sample.mirror);
    return [
      { clip, seconds: (sample.tick / sample.length) * clip.duration, weight: sample.weight },
    ];
  }

  const index = phases.findIndex((phase) => sample.tick <= phase.end);
  const phase = phases[index];
  if (!phase) throw new Error(`Basketball timeline ${sample.clip} ends before tick ${sample.tick}`);
  const previous = phases[index - 1];
  const start = previous?.end ?? 0;
  const elapsed = sample.tick - start;
  const duration = phase.end - start;
  const time = elapsed / duration;
  const get = (p: Phase) => packedClip(clips, p.clip, !!sample.mirror !== !!p.mirror);
  const clip = get(phase);
  const from = phase.from ?? 0;
  const to = Math.min(clip.duration, phase.to ?? clip.duration);
  const old = previous ? get(previous) : null;
  const oldTime =
    old && previous
      ? Math.min(
          old.duration,
          previous.reverse ? (previous.from ?? 0) : (previous.to ?? old.duration),
        )
      : 0;
  const startTime = Math.min(clip.duration, phase.reverse ? to : from);
  // Let uninterrupted source footage keep playing. Ease across a splice and
  // finish before the incoming phase's cue, even when its window is short.
  const splice = old && (old !== clip || Math.abs(oldTime - startTime) > 0.001);
  const overlap = Math.min(duration, phase.blend ?? (splice ? 3 : 0));
  const blend = old && overlap > 0 ? smooth(elapsed / overlap) : 1;
  const next = {
    clip,
    seconds: Math.min(clip.duration, mix(from, to, phase.reverse ? 1 - time : time)),
    weight: sample.weight * blend,
  };
  if (!old || blend >= 1) return [next];
  return [
    {
      clip: old,
      seconds: oldTime,
      weight: sample.weight * (1 - blend),
    },
    next,
  ];
}

/** Replay the same take and phase windows on the editor's rig. */
export function basketballStyleMotion(
  preview: BasketballStylePreview,
  clips: ReadonlyMap<string, THREE.AnimationClip>,
) {
  const { style, choice } = preview;
  if (style === 'dunk' || style === 'layup') {
    const finish = basketballFinishById.get(choice);
    if (!finish) throw new Error('Unknown basketball finish ' + choice);
    const def = defs[finish.move],
      length = def.ticks;
    const lift = (seconds: number) => liftAt(def, seconds * 60, GRAVITY);
    return {
      duration: length / 60,
      maxLift: lift((def.markers!.leave! + def.markers!.land!) / 120),
      lift,
      finish: {
        hand: finish.hand,
        move: finish.move,
        release: def.markers!.release! / 60,
        secure: (def.markers!.secure ?? 0) / 60,
      },
      pose: (seconds: number) =>
        resolveWindow(
          { clip: choice, finish: true, tick: Math.min(seconds * 60, length), length, weight: 1 },
          clips,
        ),
    };
  }
  const index = basketballStyleIndex(style, choice);
  if (style === 'stationary' || style === 'moving') {
    const recipe = basketballDribble[style][index];
    const clip = packedClip(clips, recipe.clip);
    const span = recipe.receive - recipe.push || clip.duration;
    const duration = span * 3;
    return {
      duration,
      maxLift: 0,
      lift: () => 0,
      pose: (seconds: number) => [
        {
          clip,
          seconds: (recipe.push + (seconds % span)) % clip.duration,
          weight: 1,
        },
      ],
    };
  }
  const move = basketballStyleMoves[style][0];
  const clip = binding.moves[move].clips[index];
  const def = defs[move];
  const length = def.ticks;
  const lift = (seconds: number) => liftAt(def, seconds * 60, GRAVITY);
  return {
    duration: length / 60,
    maxLift: lift(((def.markers?.leave ?? 0) + (def.markers?.land ?? 0)) / 120),
    lift,
    pose: (seconds: number) =>
      resolveWindow(
        {
          clip,
          tick: Math.min(seconds * 60, length),
          length,
          weight: 1,
        },
        clips,
      ),
  };
}

type PoseCurves = { bone: THREE.Object3D; interpolant: THREE.Interpolant }[];
type Side = 'left' | 'right';
type Hands = Side | 'both';
export type BasketballBody = JerseyProfile & {
  height: number;
  weight: number;
  appearance?: PlayerAppearance;
  styles?: BasketballStyles;
  dunkRating?: number;
  layupRating?: number;
};
const sides = ['left', 'right'] as const;

export class CourtPlayer {
  readonly root = new THREE.Group();
  readonly model: THREE.Object3D;
  private readonly modelOrigin: THREE.Vector3;
  private readonly animation: FramePoseMixer;
  private readonly uniform = new Set<THREE.MeshStandardMaterial>();
  private readonly skin = new Set<THREE.MeshStandardMaterial>();
  private readonly parts = new Map<string, THREE.Mesh>();
  readonly appearanceHead: ActorHead;
  private readonly poseCurves = new Map<string, PoseCurves>();
  private readonly adjusted = new Map<THREE.Object3D, THREE.Quaternion>();
  private readonly arms: Readonly<Record<Side, GripChain>>;
  private readonly dribbleHandBasis: Readonly<Record<Side, THREE.Quaternion>>;
  private readonly legs: Readonly<Record<Side, Chain>>;
  private readonly toes: Record<Side, THREE.Object3D>;
  private readonly hips: THREE.Object3D;
  private readonly spine: THREE.Object3D;
  private readonly chest: THREE.Object3D;
  readonly head: THREE.Object3D;
  private readonly shape: { mesh: THREE.Mesh; lean: number; thick: number }[] = [];
  private build: BasketballBody | null = null;
  private identity?: string;
  private savedAppearance?: PlayerAppearance;
  readonly jerseyPrint = jerseyPrint();
  private readonly diveSlide = new THREE.Vector3();

  constructor(
    source: THREE.Object3D,
    influences: SkinningInfluences,
    heads: PlayerHeadLibrary,
    floor: number,
    digits?: THREE.Texture,
    cloth?: THREE.Texture,
    labels?: THREE.Texture,
  ) {
    this.model = clone(source);
    this.model.position.y = floor;
    this.modelOrigin = this.model.position.clone();
    this.root.add(this.model);
    this.root.name = 'basketball-player';
    const materials = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const materialOf = (source: THREE.MeshStandardMaterial) => {
      let material = materials.get(source);
      if (!material) {
        material = source.clone();
        materials.set(source, material);
        if (material.name === 'buni') this.uniform.add(material);
        else if (['head', 'arm', 'leg'].includes(material.name)) this.skin.add(material);
        if (digits && labels && cloth && material.map === cloth)
          bindJersey(material, { digits, labels, kind: 'basketball', print: this.jerseyPrint });
      }
      return material;
    };
    const rigs = new Map<THREE.Bone[], THREE.Skeleton>();
    this.model.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) {
        node.frustumCulled = false;
        const authored = source.getObjectByName(node.name);
        if (authored instanceof THREE.SkinnedMesh) {
          const bones = authored.skeleton.bones;
          const shared = rigs.get(bones);
          if (shared) node.skeleton = shared;
          else rigs.set(bones, node.skeleton);
        }
      }
      if (!(node instanceof THREE.Mesh)) return;
      this.parts.set(node.name, node);
      node.material = Array.isArray(node.material)
        ? node.material.map(materialOf)
        : materialOf(node.material);
    });
    limitModelSkinning(this.model, influences);
    this.animation = new FramePoseMixer(this.model);
    const bone = (name: string) => {
      const found = this.model.getObjectByName(basketballRig.nodePrefix + name);
      if (!found) throw new Error(`Missing basketball rig node ${name}`);
      return found;
    };
    const arm = (side: Side) => basketballRig.arms[side].map(bone) as GripChain;
    this.arms = { left: arm('left'), right: arm('right') };
    const wristBasis = (side: Side) => {
      // Anatomical axes of the hands in this skin's bind pose.
      const sign = side === 'left' ? 1 : -1;
      return handBasis(
        new THREE.Vector3(sign * 0.943, -0.145, 0.298).normalize(),
        new THREE.Vector3(sign * 0.1, -0.88, -0.42),
      )
        .invert()
        .multiply(this.arms[side][2].getWorldQuaternion(new THREE.Quaternion()));
    };
    this.dribbleHandBasis = { left: wristBasis('left'), right: wristBasis('right') };
    this.legs = {
      left: ['LLeg', 'LShin', 'LFoot'].map(bone) as Chain,
      right: ['RLeg', 'RShin', 'RFoot'].map(bone) as Chain,
    };
    this.toes = { left: bone('LToe'), right: bone('RToe') };
    this.hips = bone('Hips');
    this.spine = bone('LowerSpine');
    this.chest = bone('UpperSpine');
    this.head = bone('Head');
    const fallback: THREE.Mesh[] = [];
    this.model.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !node.morphTargetDictionary) return;
      const lean = node.morphTargetDictionary[leanShape];
      const thick = node.morphTargetDictionary[thickShape];
      if (node.name.endsWith('headAShape')) fallback.push(node);
      if (lean !== undefined && thick !== undefined) this.shape.push({ mesh: node, lean, thick });
    });
    this.appearanceHead = new ActorHead(this.model, this.root, 'basketball', heads, fallback);
  }

  instancePart(name: string) {
    return this.parts.get(name);
  }

  setIdentity(id: string, saved?: PlayerAppearance) {
    if (this.identity === id && this.savedAppearance === saved) return;
    this.identity = id;
    this.savedAppearance = saved;
    const { tone } = resolveAppearance('basketball', id, saved);
    const [red, green, blue] = basketballTones[tone];
    for (const material of this.skin) {
      material.color.setRGB(red, green, blue);
      // The stock face shown while loading is brighter than the stock limb texture.
      if (material.name === 'head') material.color.multiplyScalar(0.68);
    }
    this.appearanceHead.setIdentity(id, saved);
  }

  setBody(body: BasketballBody | undefined, height: number, baseHeight: number) {
    const scale = (body?.height ?? height) / baseHeight;
    if ((body ?? null) === this.build && scale === this.root.scale.y) return;
    this.root.scale.setScalar(scale);
    this.build = body ?? null;
    const weight = body ? body.weight * (AVERAGE_HEIGHT / body.height) ** 2 - 205 : 0;
    for (const { mesh, lean, thick } of this.shape) {
      mesh.morphTargetInfluences![lean] = THREE.MathUtils.clamp(-weight / 45, 0, 1);
      mesh.morphTargetInfluences![thick] = THREE.MathUtils.clamp(weight / 55, 0, 1);
    }
  }

  setColor(color: string) {
    for (const material of this.uniform) material.color.set(color);
  }

  private restorePose() {
    this.model.position.copy(this.modelOrigin);
    for (const [bone, quaternion] of this.adjusted) bone.quaternion.copy(quaternion);
    this.adjusted.clear();
  }

  pose(
    parts: Sample[],
    clips: ReadonlyMap<string, THREE.AnimationClip>,
    motion: {
      player: RenderPlayer;
      finishes: BasketballFinishBank;
      cursor: number;
      tick: number;
      bounce: Dribble | null;
      pressure: number;
      carry: boolean;
      dribbleWeight: number;
      styles: StyleIndices;
      layers: readonly PoseLayer[];
    },
  ) {
    this.restorePose();
    const { player, cursor, tick, bounce, pressure, carry, dribbleWeight, styles, layers } = motion;
    const poses = parts.flatMap((part) =>
      resolve(part, part.finish ? motion.finishes.clips : clips),
    );
    if (carry && (gaitMove.has(player.move) || player.move === 'idle')) {
      const stand = packedClip(clips, '4gLfVu');
      // Keep the traveling footwork while both hands hold a chest-high pocket.
      this.animation.pose(poses);
      for (const hand of sides) this.sampleArm(stand, hand, 0.08, 0.9);
      return 0;
    }
    const gathering = player.move === 'pick-up-dribble';
    if (!bounce) {
      this.animation.pose(poses);
      this.walkArms(parts, clips);
      return 0;
    }
    const cutLoad = layers.reduce(
      (sum, layer) =>
        sum +
        layer.weight * basketballCutLoad(layer.from, layer.cursor, bounce.guard ? 1 : pressure),
      0,
    );
    // The procedural dribble belongs to the locomotion layer. Keep its weight while
    // that layer fades out, including the first tick of a crossover from a stop.
    let fixed = 0;
    let moving = 0;
    if (gathering) {
      const speed = Math.hypot(...(player.blend?.vel ?? localVelocity(player)));
      const travel = smooth((speed - 0.55) / 2.1);
      const weight = dribbleWeight * (1 - smooth(cursor / defs[player.move].ticks));
      fixed = (1 - travel) * weight;
      moving = travel * weight;
    } else {
      for (const layer of layers) {
        if (defs[layer.from].kind !== 'loop') continue;
        const travel = smooth((Math.hypot(...layer.vel) - 0.55) / 2.1);
        const weight = layer.weight * dribbleWeight;
        fixed += (1 - travel) * weight;
        moving += travel * weight;
      }
    }
    const age = tick - bounce.push;
    if (bounce.entry && !gathering) {
      const entry = smooth(age / 6);
      fixed *= entry;
      moving *= entry;
    }
    if (!fixed && !moving) {
      this.animation.pose(poses);
      this.walkArms(parts, clips);
      this.leanIntoCut(player, cursor);
      return 0;
    }
    const stationary = bounce.guard
      ? basketballDribble.protect[0]
      : basketballDribble.stationary[styles.stationary];
    const sample = (recipe: DribbleRecipe, hand: Side = bounce.hand) => {
      const clip = packedClip(clips, recipe.clip, hand === 'left');
      return { clip, seconds: bounceClock(recipe, bounce, age, clip.duration) };
    };
    const readyWeight = fixed * 0.88;
    for (const pose of poses) pose.weight *= 1 - readyWeight;
    const ready = sample(stationary);
    if (readyWeight > 0) {
      const transfer = bounce.transfer;
      const across = transfer ? transferLane(transfer, tick).across : 1;
      if (transfer && across < 1) {
        const sending = sample(stationary, transfer.sending);
        poses.push({
          clip: sending.clip,
          seconds: sending.seconds,
          weight: readyWeight * (1 - across),
        });
      }
      poses.push({
        clip: ready.clip,
        seconds: ready.seconds,
        weight: readyWeight * across,
      });
    }
    this.animation.pose(poses);
    this.walkArms(parts, clips);
    if (moving > 0) {
      const recipe = bounce.guard ? stationary : basketballDribble.moving[styles.moving];
      const { clip, seconds } = sample(recipe);
      const guide = bounce.hand === 'left' ? 'right' : 'left';
      if (bounce.transfer && bounce.transfer.sending !== bounce.transfer.receiving) {
        const { sending, receiving } = transferArmBlend(bounce.transfer, tick);
        const outgoing = sample(recipe, bounce.transfer.sending);
        this.sampleArm(outgoing.clip, bounce.transfer.sending, outgoing.seconds, moving * sending);
        this.sampleArm(clip, bounce.hand, seconds, moving * receiving);
      } else {
        // Keep the gait's counter-swing in the free arm. The dribble clip leads the
        // ball-side arm, with only a lighter overlay on the guide arm and torso.
        const protection = bounce.guard ? 1 : pressure;
        this.sampleRotation(clip, 'torso', seconds, moving * (0.42 + 0.47 * protection));
        this.sampleArm(clip, bounce.hand, seconds, moving * 0.86);
        this.sampleArm(clip, guide, seconds, moving * (0.14 + 0.6 * protection));
      }
    }
    if (!gathering) {
      // The standing takes and timed cuts already bend their knees. The
      // locomotion clips need the extra load when their arms are overlaid.
      const load = (bounce.guard ? 1 : pressure) * 0.08;
      this.lowerDribble((0.045 + load) * moving + cutLoad * moving);
      this.leanIntoCut(player, cursor);
    }
    if (gathering && bounce.guard) this.reachLowDribble(bounce.hand, bounce.top, fixed + moving);
    return readyWeight;
  }

  private leanIntoCut(player: RenderPlayer, cursor: number) {
    if (!player.cut) return;
    const def = defs[player.move];
    const plant = def.markers?.plant;
    if (plant === undefined) return;
    const { x, z } = player.cut;
    const effort = smooth((Math.hypot(x, z) - 0.5) / 3);
    const into = smooth((cursor - plant + 2) / 4);
    const out = 1 - smooth((cursor - plant - 2) / Math.max(1, def.ticks - plant - 2));
    const lean = 0.12 * effort * into * out;
    if (lean <= 0) return;
    // Shift the shoulders into the exit as the planting leg takes the load.
    const parent = this.spine.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    const axis = new THREE.Vector3(z, 0, -x).normalize().applyQuaternion(parent);
    this.keepRotation(this.spine);
    this.spine.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, lean));
  }

  private walkArms(parts: readonly Sample[], clips: ReadonlyMap<string, THREE.AnimationClip>) {
    for (const part of parts) {
      if (part.weight <= 0 || (part.clip !== 'walk:0' && part.clip !== 'walk-to-bench:0')) continue;
      const swing = packedClip(clips, '3LG1A4');
      const phase = (part.tick / part.length + 0.5) % 1;
      for (const hand of sides) this.sampleArm(swing, hand, phase * swing.duration, part.weight);
    }
  }

  /** Use part of the dive's authored travel to bridge the gap between the body and its reach. */
  diveFor(ball: THREE.Vector3, cursor: number, held: boolean, radius: number) {
    const reach = smooth((cursor - 4) / 7) * (1 - smooth((cursor - 16) / 11));
    const target = ball.clone();
    if (held) {
      // Bring the ball in low against the torso, then lift the pocket as he gets up.
      const pocket = this.chest.getWorldPosition(new THREE.Vector3());
      pocket.add(new THREE.Vector3(0.25, -0.12, 0).applyQuaternion(this.root.quaternion));
      pocket.y = Math.max(radius, pocket.y);
      const tuck = smooth((cursor - 13) / 8) * (1 - smooth((cursor - 33) / 7));
      target.lerp(pocket, tuck);
    }
    if (reach > 0) {
      const grip = this.root.worldToLocal(this.ballSocket('both'));
      const relative = this.root.worldToLocal(target.clone());
      this.diveSlide.set(
        THREE.MathUtils.clamp(relative.x - grip.x, 0, 0.48) * reach,
        0,
        THREE.MathUtils.clamp(relative.z - grip.z, -0.2, 0.2) * reach,
      );
      this.model.position.add(this.diveSlide);
    }
    this.pullHands('both', target, held ? 1 : reach, 0.75);
    if (!held) return;
    const socket = this.ballSocket('both');
    target.add(socket.sub(target).clampLength(0, 0.14));
    target.y = Math.max(radius, target.y);
    return target;
  }

  lineup(time: number, slot: number, clips: ReadonlyMap<string, THREE.AnimationClip>) {
    const pose = basketballLineup[slot % basketballLineup.length];
    const phase = (1 - Math.cos(time * 1.7 + slot * 2.4)) / 2;
    this.restorePose();
    this.animation.pose([
      {
        clip: packedClip(clips, pose.clip),
        seconds: mix(pose.from, pose.to, phase),
        weight: 1,
      },
    ]);
  }

  private sampleArm(clip: THREE.AnimationClip, hand: Side, seconds: number, weight: number) {
    this.sampleRotation(clip, hand, seconds, weight);
  }

  spinDribbleArms(layers: readonly PoseLayer[], clips: ReadonlyMap<string, THREE.AnimationClip>) {
    const spin = defs['spin-move'];
    const behind = defs['behind-back'];
    const stages = (def: MoveDef) => {
      const { release, bounce, secure } = def.markers!;
      return [0, release!, bounce!, secure!, def.ticks];
    };
    const from = stages(spin);
    const to = stages(behind);
    for (const layer of layers) {
      if (layer.from !== 'spin-move' || !layer.weight) continue;
      const cursor = Math.min(spin.ticks, layer.cursor);
      const i = from.findIndex((at) => cursor <= at && at > 0) - 1;
      const tick = mix(to[i], to[i + 1], (cursor - from[i]) / (from[i + 1] - from[i]));
      // Use the spin take's planted turn. Its arms hold a two-handed pose, so
      // sample the authored wrap for the sending and receiving reaches.
      for (const pose of resolveWindow(
        {
          clip: binding.moves['behind-back'].clips[0],
          tick,
          length: behind.ticks,
          mirror: layer.dir < 0,
          weight: layer.weight,
        },
        clips,
      ))
        for (const hand of sides) this.sampleArm(pose.clip, hand, pose.seconds, pose.weight);
    }
  }

  private sampleRotation(
    clip: THREE.AnimationClip,
    region: Side | 'torso',
    seconds: number,
    weight: number,
  ) {
    if (weight <= 0) return;
    const key = clip.name + ':' + region;
    let curves = this.poseCurves.get(key);
    if (!curves) {
      const side = region === 'right' ? 'R' : 'L';
      curves = [];
      for (const track of clip.tracks) {
        if (!track.name.endsWith('.quaternion')) continue;
        const name = track.name.slice(0, -'.quaternion'.length);
        if (!name.startsWith(basketballRig.nodePrefix)) continue;
        const joint = name.slice(basketballRig.nodePrefix.length);
        if (
          region === 'torso'
            ? !dribbleTorso.test(joint)
            : !joint.startsWith(side) || !/Shoulder|Arm|arm|Hand/.test(joint)
        )
          continue;
        const bone = this.model.getObjectByName(name);
        if (bone) {
          curves.push({
            bone,
            interpolant: new THREE.QuaternionLinearInterpolant(track.times, track.values, 4),
          });
        }
      }
      this.poseCurves.set(key, curves);
    }
    const target = new THREE.Quaternion();
    for (const { bone, interpolant } of curves) {
      this.keepRotation(bone);
      bone.quaternion.slerp(target.fromArray(interpolant.evaluate(seconds)), weight);
    }
  }

  guardArms(
    move: string,
    direction: number,
    cursor: number,
    weight: number,
    ballAngle: number,
    clips: ReadonlyMap<string, THREE.AnimationClip>,
  ) {
    if (move === 'steal-reach') {
      const stance = packedClip(clips, '3mZiqI');
      const t = mix(0.16, 0.55, smooth(cursor / defs[move].ticks));
      this.sampleArm(stance, direction < 0 ? 'right' : 'left', t, weight * 0.55);
      return;
    }
    if (move !== 'hands-up' && move !== 'stance-deny' && move !== 'post-front') return;
    const high = move === 'hands-up';
    const right = basketballDenyRightWeight(ballAngle);
    for (const side of sides) {
      const sign = side === 'left' ? -1 : 1;
      const armWeight = weight * (high ? 1 : (side === 'right' ? right : 1 - right) * 0.62);
      if (armWeight <= 0) continue;
      const shade = Math.sin(ballAngle);
      const guide = this.root.localToWorld(
        new THREE.Vector3(0.14, high ? 1.38 : 1.12, sign * 0.48),
      );
      const armUp = this.root.localToWorld(
        new THREE.Vector3(
          0.29 + 0.07 * sign * shade,
          high ? 1.86 : 1.24,
          sign * 0.33 + 0.13 * shade,
        ),
      );
      fitLimb(this.arms[side], armUp, armWeight, 0.95, (bone) => this.keepRotation(bone), {
        pole: guide,
        rotation: high ? 0 : 0.5,
      });
      if (!high) continue;
      // Keep the hand aligned with this raised forearm, with the palm facing play.
      const wrist = this.arms[side][2];
      const forearm = wrist
        .getWorldPosition(new THREE.Vector3())
        .sub(this.arms[side][1].getWorldPosition(new THREE.Vector3()))
        .normalize();
      const facing = this.root.getWorldQuaternion(new THREE.Quaternion());
      const palm = new THREE.Vector3(1, 0, 0).applyQuaternion(facing);
      if (Math.abs(palm.dot(forearm)) > 0.98) palm.set(0, 1, 0).applyQuaternion(facing);
      const world = handBasis(forearm, palm).multiply(this.dribbleHandBasis[side]);
      this.keepRotation(wrist);
      const local = wrist
        .parent!.getWorldQuaternion(new THREE.Quaternion())
        .invert()
        .multiply(world);
      wrist.quaternion.slerp(local, weight * 0.85);
    }
  }

  /** Bend the authored pose without turning the simulation root or dragging its planted feet. */
  travelPose(
    angles: ReturnType<typeof basketballTravelAngles>,
    weight: number,
    look: number,
    guard: number,
  ) {
    if (weight <= 0 && look === 0) return;
    const axes = this.root.getWorldQuaternion(new THREE.Quaternion());
    const tilt = (joint: THREE.Object3D, x: number, y: number, z: number) => {
      if (Math.abs(x) + Math.abs(y) + Math.abs(z) < 0.002) return;
      const frame = joint
        .parent!.getWorldQuaternion(new THREE.Quaternion())
        .invert()
        .multiply(axes);
      const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
      this.keepRotation(joint);
      joint.quaternion.premultiply(frame.clone().multiply(delta).multiply(frame.invert()));
    };
    const { hip, bank, pitch } = angles;
    tilt(this.hips, bank * weight * 0.51, hip * weight, -pitch * weight * 0.4);
    tilt(
      this.spine,
      bank * weight * 0.45,
      -hip * weight * (0.36 + 0.36 * guard) + look * 0.18,
      -pitch * weight * 0.64,
    );
    tilt(this.head, 0, look * 0.64, 0);
  }

  private keepRotation(bone: THREE.Object3D) {
    if (!this.adjusted.has(bone)) this.adjusted.set(bone, bone.quaternion.clone());
  }

  plantFoot(side: Side, pos: THREE.Vector3, weight: number) {
    fitLimb(this.legs[side], pos, weight, 0.32, (bone) => this.keepRotation(bone));
  }

  /** Preserve the crouch in the hips while keeping the handler's eyes up. */
  finishDribblePose(plant: number, look: number) {
    const scale = this.root.scale.y;
    if (plant > 0 && this.root.position.y <= 0.035) {
      const ground = this.root.position.y;
      const shoes = sides.map((side) => {
        const ankle = this.legs[side][2].getWorldPosition(new THREE.Vector3());
        const toe = this.toes[side].getWorldPosition(new THREE.Vector3());
        const rise = Math.min(ankle.y - 0.125 * scale, toe.y - 0.05 * scale) - ground;
        return { side, ankle, rise };
      });
      const lowest = Math.min(...shoes.map(({ rise }) => rise));
      // The silhouette needs a support foot, even in low takes where the
      // original horizontal travel was baked out. Extend toward the current
      // footprint without dragging a planted shoe horizontally.
      for (const { side, ankle, rise } of shoes) {
        const support = 1 - smooth((rise - lowest) / (0.07 * scale));
        const gap = Math.max(0, rise - 0.014 * scale);
        ankle.y -= gap;
        if (gap > 0.004) this.plantFoot(side, ankle, support * plant);
      }
    }
    if (look <= 0) return;
    const chest = this.chest.getWorldPosition(new THREE.Vector3());
    const hip = this.hips.getWorldPosition(new THREE.Vector3());
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion);
    const tilt = Math.atan2(chest.sub(hip).dot(forward), Math.max(0.08, chest.y));
    const excess = Math.max(0, tilt - 0.43);
    const facing = Math.atan2(forward.z, forward.x);
    if (excess > 0) this.pitchToward(facing, -Math.min(0.21, excess) * look);
    const axis = new THREE.Vector3(-forward.z, 0, forward.x);
    const turn = new THREE.Quaternion().setFromAxisAngle(axis, (0.06 + excess * 0.32) * look);
    const world = turn.multiply(this.head.getWorldQuaternion(new THREE.Quaternion()));
    this.keepRotation(this.head);
    this.head.quaternion.copy(
      this.head.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world),
    );
  }

  private socket(side: Side) {
    return this.arms[side][3].getWorldPosition(new THREE.Vector3());
  }

  ballSocket(hand: Hands) {
    return hand === 'both'
      ? this.socket('left').lerp(this.socket('right'), 0.5)
      : this.socket(hand);
  }

  shieldBall(layers: readonly PoseLayer[]) {
    let sweep = 0;
    let turn = 0;
    for (const layer of layers) {
      if (layer.from !== 'rip-through') continue;
      const motion = layer.weight * smooth(layer.cursor / ripSweepTicks);
      sweep += motion;
      turn += motion * layer.dir;
    }
    if (sweep <= 0) return false;

    // Turn and dip the shoulders with the held ball while the hips and feet stay planted.
    // The outgoing pose's weight eases the shoulders back into the next move.
    const tilt = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0.06 * turn, -0.32 * turn, -0.12 * sweep, 'YXZ'),
    );
    const axes = this.spine
      .parent!.getWorldQuaternion(new THREE.Quaternion())
      .invert()
      .multiply(this.root.getWorldQuaternion(new THREE.Quaternion()));
    this.keepRotation(this.spine);
    this.spine.quaternion.premultiply(axes.clone().multiply(tilt).multiply(axes.invert()));
    return true;
  }

  ripPocket(ball: THREE.Vector3) {
    const pocket = this.root.worldToLocal(ball.clone());
    const low = smooth((0.98 - pocket.y) / 0.22);
    // Sweep across in front of the planted knees so clearance does not switch sides mid-move.
    pocket.x = Math.max(pocket.x, 0.25 + 0.13 * low);
    pocket.y = Math.max(pocket.y, 0.73);
    return this.root.localToWorld(pocket);
  }

  shootingGrip(
    ball: THREE.Vector3,
    hand: Side,
    lift: number,
    launch: number,
    radius: number,
    cup = 0,
  ) {
    const pocket = this.ballSocket('both').lerp(this.ballSocket(hand), lift);
    const contact = this.clearBall(pocket, lift < 0.5 ? 'both' : hand, radius);
    contact.lerp(ball, launch);
    this.pullHands(hand, contact, 1, 0.43, cup);
    this.pullHands(hand === 'right' ? 'left' : 'right', contact, 1 - lift, 0.43, cup);
    return contact;
  }

  finishingGrip(
    ball: THREE.Vector3,
    hand: Side,
    extension: number,
    launch: number,
    radius: number,
    authored = 0,
  ) {
    if (extension === 0) return this.twoHandGrip(ball, radius, 1, 0);
    const guide = hand === 'right' ? 'left' : 'right';
    // The clip carries the ball up off the plant. The worker's launch point
    // takes over before release, so the ball never jumps from the waist to the air.
    const socket = this.ballSocket('both').lerp(this.ballSocket(hand), extension);
    const offset = socket.sub(ball).clampLength(0, 0.24 + authored * 0.6);
    const contact = this.clearBall(ball.clone().add(offset), hand, radius).lerp(ball, launch);
    this.pullHands(hand, contact, 1, 0.48);
    this.pullHands(guide, contact, 1 - extension, 0.43, 1 - extension);
    return contact;
  }

  dunkGrip(ball: THREE.Vector3, singleHand: number, weight: number, hand: Side = 'right') {
    // The guide releases through the lift; an unsigned hand weight keeps a two-hand grip.
    this.pullHands(hand, ball, weight, 0.62);
    this.pullHands(hand === 'left' ? 'right' : 'left', ball, weight * (1 - singleHand), 0.62);
    const grip = this.ballSocket('both').lerp(this.ballSocket(hand), singleHand);

    // The ball anchor describes a fully extended reach. Give the filmed body enough lift
    // to meet it at the top of the jump, while keeping the takeoff and landing at the floor.
    const lift = weight * smooth((this.root.position.y - 0.26) / 0.46);
    if (lift > 0) {
      const reach = ball.clone().sub(grip).clampLength(0, 0.26);
      this.model.position.add(
        reach
          .multiplyScalar(lift / this.root.scale.y)
          .applyQuaternion(this.root.quaternion.clone().invert()),
      );
    }
    return this.ballSocket('both').lerp(this.ballSocket(hand), singleHand);
  }

  easeShootingWrist(hand: Side, weight: number) {
    if (weight <= 0) return;
    const [, elbow, wrist] = this.arms[hand];
    const from = wrist.getWorldQuaternion(new THREE.Quaternion());
    const axes = from.clone().multiply(this.dribbleHandBasis[hand].clone().invert());
    const fingers = new THREE.Vector3(1, 0, 0).applyQuaternion(axes);
    const forearm = wrist
      .getWorldPosition(new THREE.Vector3())
      .sub(elbow.getWorldPosition(new THREE.Vector3()))
      .normalize();
    const extra = fingers.angleTo(forearm) - THREE.MathUtils.degToRad(70);
    if (extra <= 0) return;
    // Leave the release flick in place without letting a clip blend fold the hand at a right angle.
    const turn = new THREE.Quaternion().setFromUnitVectors(fingers, forearm);
    const aim = elbow
      .getWorldQuaternion(new THREE.Quaternion())
      .invert()
      .multiply(turn)
      .multiply(from);
    this.keepRotation(wrist);
    wrist.quaternion.rotateTowards(aim, extra * weight);
  }

  twoHandGrip(ball: THREE.Vector3, radius: number, weight: number, settle: number) {
    if (weight < 1e-5) return ball;
    const lift = smooth((this.root.worldToLocal(ball.clone()).y - 1.55) / 0.55);
    const palms = sides.map((side) => {
      const sign = side === 'left' ? -1 : 1;
      const fingers = new THREE.Vector3(mix(0.89, 0.38, lift), mix(0.44, 0.91, lift), -sign * 0.12)
        .normalize()
        .applyQuaternion(this.root.quaternion);
      const palm = new THREE.Vector3(0, 0.24, -sign).applyQuaternion(this.root.quaternion);
      const aim = handBasis(fingers, palm).multiply(this.dribbleHandBasis[side]);
      return this.arms[side][2].getWorldQuaternion(new THREE.Quaternion()).slerp(aim, weight);
    });
    let contact = ball.clone().lerp(this.clearBall(ball, 'both', radius), settle);
    for (let pass = 0; pass < 3; pass++) {
      for (const [index, side] of sides.entries()) {
        const arm = this.arms[side];
        const [shoulder, elbow, wrist] = arm;
        const sign = side === 'left' ? -1 : 1;
        const rotation = palms[index].clone();
        const wristAt = wrist.getWorldPosition(new THREE.Vector3());
        if (pass > 0) {
          const axes = rotation.clone().multiply(this.dribbleHandBasis[side].clone().invert());
          const fingers = new THREE.Vector3(1, 0, 0).applyQuaternion(axes);
          const forearm = wristAt
            .clone()
            .sub(elbow.getWorldPosition(new THREE.Vector3()))
            .normalize();
          const bend = fingers.angleTo(forearm);
          const limit = THREE.MathUtils.degToRad(55);
          if (bend > limit) {
            const turn = new THREE.Quaternion().setFromUnitVectors(fingers, forearm);
            rotation.premultiply(new THREE.Quaternion().slerp(turn, weight * (1 - limit / bend)));
          }
        }

        // Solve from the rig's ball center after turning the palm toward the ball.
        const offset = this.socket(side)
          .sub(wristAt)
          .applyQuaternion(wrist.getWorldQuaternion(new THREE.Quaternion()).invert())
          .applyQuaternion(rotation);
        const guide = new THREE.Vector3(-0.15, -0.54, sign * 0.36)
          .applyQuaternion(this.root.quaternion)
          .add(shoulder.getWorldPosition(new THREE.Vector3()));
        fitLimb(arm, contact.clone().sub(offset), weight, 0.67, (bone) => this.keepRotation(bone), {
          pole: guide,
          rotation: 0,
          minimumElbowAngle: gripElbowAngle,
          alignElbow: true,
        });
        this.keepRotation(wrist);
        wrist.quaternion.copy(
          elbow.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(rotation),
        );
      }
      if (pass === 0 && settle > 0) {
        const miss = this.ballSocket('both').sub(contact);
        if (miss.lengthSq() >= 0.005 ** 2) {
          // If the engine hold is beyond the pose's reach, bring the mesh onto the shared grip.
          const fit = contact.clone().add(miss.clampLength(0, radius));
          contact.lerp(this.clearBall(fit, 'both', radius), settle);
        }
      }
    }
    return contact;
  }

  overheadCatchGrip(ball: THREE.Vector3, radius: number, lower: number) {
    // Keep the reach overhead at the catch, then follow the torso down into a secure hold.
    const pocket = this.root.localToWorld(new THREE.Vector3(...ANCHORS['two-hands-chest'].at));
    const chest = this.chest.getWorldPosition(new THREE.Vector3());
    pocket.y = Math.min(pocket.y, chest.y);
    return this.twoHandGrip(ball.clone().lerp(pocket, lower), radius, 1, lower);
  }

  scoopGrip(ball: THREE.Vector3, radius: number, lift: number) {
    const forward = new THREE.Vector3(0.31, -0.15, 0)
      .multiplyScalar(this.root.scale.y)
      .applyQuaternion(this.root.quaternion);
    const pocket = this.chest.getWorldPosition(new THREE.Vector3()).add(forward);
    return this.twoHandGrip(ball.clone().lerp(pocket, lift), radius, 1, lift);
  }

  pullHands(
    hand: Hands,
    ball: THREE.Vector3,
    weight = 1,
    limit = 0.48,
    cup = hand === 'both' ? 1 : 0,
  ) {
    if (weight < 1e-5) return;
    for (const side of hand === 'both' ? sides : [hand]) {
      const arm = this.arms[side];
      const wrist = arm[2];
      const sign = side === 'left' ? -1 : 1;
      const shoulder = arm[0].getWorldPosition(new THREE.Vector3());
      const wristAt = wrist.getWorldPosition(new THREE.Vector3());
      const socket = this.socket(side);
      // A two-handed grip cups the ball from underneath. Offsetting by the
      // clip's open hand can place the wrist on the wrong side of the elbow.
      const offset = wristAt.sub(socket);
      const underneath = new THREE.Vector3(0, -0.78, sign * 0.63)
        .applyQuaternion(this.root.quaternion)
        .multiplyScalar(offset.length());
      const target = offset.lerp(underneath, cup).add(ball);
      const gap = socket.distanceTo(ball);
      const guide = new THREE.Vector3(-0.16, -0.56, sign * mix(0.46, 0.18, cup))
        .applyQuaternion(this.root.quaternion)
        .add(shoulder);
      const pole = arm[1].getWorldPosition(new THREE.Vector3()).lerp(guide, smooth(gap / 0.28));
      fitLimb(arm, target, weight, limit, (bone) => this.keepRotation(bone), {
        pole,
        rotation: 0,
        minimumElbowAngle: gripElbowAngle,
        alignElbow: true,
      });
      // Keep the clip's wrist roll. Aim the palm only as far as a small wrist
      // correction allows, then let the ball sit at the achievable grip.
      const at = wrist.getWorldPosition(new THREE.Vector3());
      const from = this.socket(side).sub(at);
      const to = ball.clone().sub(at);
      if (from.lengthSq() < 1e-5 || to.lengthSq() < 0.01) continue;
      const turn = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
      const angle = turn.angleTo(new THREE.Quaternion());
      if (angle < 0.02) continue;
      const world = turn.multiply(wrist.getWorldQuaternion(new THREE.Quaternion()));
      const local = wrist
        .parent!.getWorldQuaternion(new THREE.Quaternion())
        .invert()
        .multiply(world);
      this.keepRotation(wrist);
      wrist.quaternion.slerp(local, weight * Math.min(1, 0.36 / angle));
    }
  }

  dribblePath(
    ball: THREE.Vector3,
    dribble: Dribble,
    tick: number,
    radius: number,
    move: string,
    cursor: number,
  ) {
    const hand = dribble.hand;
    const side = hand === 'left' ? -1 : 1;
    const transfer = dribble.transfer;
    if (transfer?.worker && tick <= transfer.secure)
      return this.clearDribbleBall(ball, dribble, tick, radius);
    const local = this.root.worldToLocal(ball.clone());
    // Keep the same lane at the top when the bounce clock restarts.
    const settle = dribble.entry
      ? smooth((tick - dribble.push) / THREE.MathUtils.clamp(dribble.floor, 1, 8))
      : 1;
    const normalX = mix(
      local.x,
      THREE.MathUtils.clamp(local.x, dribble.guard ? -0.23 : 0.31, dribble.guard ? 0.49 : 0.62),
      settle,
    );
    const normalZ = mix(
      local.z,
      side * THREE.MathUtils.clamp(side * local.z, dribble.guard ? 0.37 : 0.27, 0.61),
      settle,
    );
    // A first push from the far hand passes in front of the thighs before it
    // moves down the dribbling side. Stay clear of the knees as the pose crouches.
    const crossing = dribble.entry ? smooth((-side * local.z + 0.05) / 0.15) : 0;
    local.x = normalX + 0.23 * crossing * 4 * settle * (1 - settle);
    if (!transfer || tick > transfer.secure) {
      local.z = normalZ;
      if (move === 'in-and-out' && cursor < defs[move].markers!.release!) {
        const fake = smooth(cursor / defs[move].markers!.release!);
        local.z = mix(normalZ, side * 0.27, fake);
        local.x += 0.14 * fake;
      }
      return this.clearBall(this.root.localToWorld(local), hand, radius);
    }
    const { across, around, forward } = transferLane(transfer, tick);
    const back = aroundTheBack(transfer.move);
    const behind = transfer.move === 'behind-back';
    const launchX = behind ? backTransferPocket.forward : normalX;
    const launchWidth = behind
      ? backTransferPocket.width
      : THREE.MathUtils.clamp(-side * local.z, 0.27, 0.61);
    local.x = mix(mix(launchX, normalX, across), forward, around);
    const rising = Math.max(0, 2 * across - 1);
    // Give a rear bounce room to clear the receiving leg as it rises around the hip.
    const clearance = back ? side * 0.23 * Math.sin(Math.PI * rising) : 0;
    local.z = across < 0.5 ? -side * launchWidth * (1 - 2 * across) : normalZ * rising + clearance;
    // The footwork comes from the clip. At the middle let the ball take the
    // narrowest path outside the legs without pulling a planted foot aside.
    const nearHand = across < 0.5 ? transfer.sending : hand;
    return this.clearBall(this.root.localToWorld(local), nearHand, radius);
  }

  dribblePalm(hand: Side, target: THREE.Vector3, weight: number, preserveWrist = false) {
    const side = hand === 'left' ? -1 : 1;
    const arm = this.arms[hand];
    const [shoulder, elbow, wrist] = arm;
    const down = new THREE.Vector3(0.18, -1, 0.04 * side)
      .normalize()
      .applyQuaternion(this.root.quaternion);
    const softElbow = new THREE.Vector3(-0.15, -0.34, side * 0.16)
      .applyQuaternion(this.root.quaternion)
      .add(shoulder.getWorldPosition(new THREE.Vector3()));
    const pole = elbow.getWorldPosition(new THREE.Vector3());
    if (!preserveWrist) pole.lerp(softElbow, 0.8);
    const authored = wrist.quaternion.clone();
    const keep = (bone: THREE.Object3D) => this.keepRotation(bone);
    const orient = () => {
      if (preserveWrist) return;
      const forearm = wrist
        .getWorldPosition(new THREE.Vector3())
        .sub(elbow.getWorldPosition(new THREE.Vector3()))
        .normalize();
      const forward = new THREE.Vector3(1, -0.3, side * 0.08)
        .applyQuaternion(this.root.quaternion)
        .normalize();
      // Keep the wrist close to neutral even after the ball has left the palm.
      const bend = new THREE.Quaternion().setFromUnitVectors(forearm, forward);
      bend.rotateTowards(
        new THREE.Quaternion(),
        Math.max(0, bend.angleTo(new THREE.Quaternion()) - 0.4),
      );
      const fingers = forearm.applyQuaternion(bend).normalize();
      const world = handBasis(fingers, down).multiply(this.dribbleHandBasis[hand]);
      this.keepRotation(wrist);
      const local = elbow.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world);
      // Keep the palm correction relative to the fitted forearm so it cannot
      // counter-rotate the wrist when the elbow moves.
      wrist.quaternion.copy(authored).rotateTowards(local, 0.7 * weight);
    };
    orient();
    for (let i = 0; i < 2; i++) {
      const goal = wrist.getWorldPosition(new THREE.Vector3()).add(target).sub(this.socket(hand));
      fitLimb(arm, goal, i === 0 ? weight : weight * weight, i === 0 ? 0.55 : 0.17, keep, {
        pole,
        rotation: 0,
        minimumElbowAngle: gripElbowAngle,
        alignElbow: true,
      });
      orient();
    }
    return this.socket(hand);
  }

  /** The drawn ball takes its final contact position from the fitted palm. The authored
   * wrist leads the reach, and the simulated path leads between the two contact windows. */
  bindDribbleContact(hand: Side, path: THREE.Vector3, weight: number) {
    if (weight <= 0) return;
    const pocket = this.dribblePalm(hand, path, weight * 0.75, true);
    path.lerp(pocket, weight);
  }

  clearDribbleBall(ball: THREE.Vector3, dribble: Dribble, tick: number, radius: number) {
    const transfer = dribble.transfer;
    if (!transfer) return this.clearBall(ball, dribble.hand, radius);
    const hand = tick <= transfer.floor ? transfer.sending : transfer.receiving;
    // Keep the crossing lane continuous near the shoes. Let the player make
    // contact on the side of the ball where the move starts or finishes.
    const middle =
      tick >= (transfer.start + transfer.floor) / 2 &&
      tick <= (transfer.floor + transfer.secure) / 2;
    if (!middle || transfer.sending === transfer.receiving)
      return this.clearBall(ball, hand, radius);
    let escape: THREE.Vector3 | undefined;
    if (transfer.move === 'between-legs') {
      const left = this.legs.left[2].getWorldPosition(new THREE.Vector3());
      const right = this.legs.right[2].getWorldPosition(new THREE.Vector3());
      escape = left.lerp(right, 0.5).sub(ball).setY(0);
    } else if (transfer.move === 'spin-move') {
      escape = ball.clone().sub(this.root.position).setY(0);
    } else {
      escape = new THREE.Vector3(transfer.move === 'behind-back' ? -1 : 1, 0, 0)
        .applyQuaternion(this.root.quaternion);
    }
    return this.clearBall(ball, hand, radius, escape);
  }

  followBounce(hand: Side, path: THREE.Vector3, bounce: Dribble, tick: number, weight = 1) {
    const age = tick - bounce.push;
    const top = this.root.position.y + bounce.top;
    const floor = Math.max(1, bounce.floor);
    // Reach down through the push, then let the hand float back up as the ball returns.
    // The lowest comfortable reach depends on the height of this bounce.
    const stroke =
      age <= floor
        ? smooth(age / floor)
        : 1 - smooth((age - floor) / Math.max(1, bounce.period - floor));
    const low =
      top - this.root.scale.y * (bounce.guard ? 0.07 + 0.055 * stroke : 0.14 + 0.12 * stroke);
    const goal = path.clone();
    const gap = goal.y - low;
    goal.y = low + (gap + Math.hypot(gap, 0.04)) * 0.5;
    return this.dribblePalm(hand, goal, weight);
  }

  private reachLowDribble(hand: Side, height: number, weight: number) {
    if (weight <= 0) return;
    const target = this.root.localToWorld(
      new THREE.Vector3(0.34, height / this.root.scale.y, hand === 'left' ? -0.38 : 0.38),
    );
    const [shoulder, elbow, wrist] = this.arms[hand].map((bone) =>
      bone.getWorldPosition(new THREE.Vector3()),
    );
    const reach = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist) + 0.06;
    const dip = Math.min(shoulder.distanceTo(target) - reach, maxDribbleDip);
    this.lowerDribble(dip * weight);
  }

  private lowerDribble(by: number) {
    if (by < 0.005) return;
    // Keep the authored shoes at their current heights while the knees take the load.
    // The posture and the contact fit share the same limit.
    const scale = this.root.scale.y;
    const lowered = Math.max(
      this.modelOrigin.y - maxDribbleDip / scale,
      this.model.position.y - by / scale,
    );
    if (lowered >= this.model.position.y) return;
    const [left, right] = sides.map((side) =>
      this.legs[side][2].getWorldPosition(new THREE.Vector3()),
    );
    this.model.position.y = lowered;
    this.plantFoot('left', left, 1);
    this.plantFoot('right', right, 1);
  }

  clearBall(ball: THREE.Vector3, hand: Hands, radius: number, escape?: THREE.Vector3) {
    const result = ball.clone();
    const scale = this.root.scale.y;
    const local = this.root.worldToLocal(ball.clone());
    const side = hand === 'both' ? Math.sign(local.z) : hand === 'left' ? -1 : 1;
    // Shift around the near side of the body, on the same side as the dribbling hand.
    // The vertical draw position still comes from the bounce or flight.
    const fallback =
      escape && escape.lengthSq() > 0.0025
        ? escape.normalize()
        : new THREE.Vector3(hand === 'both' ? 1 : 0.55, 0, side)
            .applyQuaternion(this.root.quaternion)
            .normalize();
    const capsule = (from: THREE.Object3D, to: THREE.Object3D, width: number) => ({
      line: new THREE.Line3(
        from.getWorldPosition(new THREE.Vector3()),
        to.getWorldPosition(new THREE.Vector3()),
      ),
      reach: radius + scale * width,
    });
    const body = [
      capsule(this.hips, this.chest, 0.18),
      capsule(this.arms.left[0], this.arms.right[0], 0.09),
      capsule(this.head, this.head, 0.113),
    ];
    for (const side of sides) {
      const [thigh, shin, ankle] = this.legs[side];
      body.push(
        capsule(thigh, shin, 0.093),
        capsule(shin, ankle, 0.076),
        capsule(ankle, this.toes[side], 0.09),
      );
    }
    const closest = new THREE.Vector3();
    // A sideways push off one leg can bring the ball near the other. Recheck
    // the contact surfaces after moving, particularly on a crossing stride.
    for (let pass = 0; pass < 5; pass++) {
      let moved = false;
      for (const { line, reach } of body) {
        line.closestPointToPoint(result, true, closest);
        const dx = result.x - closest.x,
          dy = result.y - closest.y,
          dz = result.z - closest.z;
        const horizontal = Math.hypot(dx, dz);
        const clearance = Math.sqrt(Math.max(0, reach * reach - dy * dy));
        if (horizontal >= clearance) continue;
        const outward =
          horizontal > 0.015 && (!escape || dx * fallback.x + dz * fallback.z > 0)
            ? new THREE.Vector3(dx / horizontal, 0, dz / horizontal)
            : fallback;
        const along = dx * outward.x + dz * outward.z;
        const distance =
          Math.sqrt(Math.max(0, along * along + clearance * clearance - horizontal * horizontal)) -
          along;
        result.addScaledVector(outward, distance + 0.003);
        moved = true;
      }
      if (!moved) return result;
    }
    const overlaps = (point: THREE.Vector3) =>
      body.some(
        ({ line, reach }) =>
          line.closestPointToPoint(point, true, closest).distanceToSquared(point) < reach ** 2,
      );
    if (!overlaps(result)) return result;
    // If both legs are crossing this spot, the closest exits on each capsule
    // can point back into one another. In that case keep moving out on the hand's side.
    const exit = ball.clone();
    for (let step = 0; step < 12; step++) {
      exit.addScaledVector(fallback, 0.04);
      if (!overlaps(exit)) return exit;
    }
    return result;
  }

  /** Tight space calls for a short, balanced step. Only brace for people in the path. */
  brace(player: RenderPlayer, others: readonly RenderPlayer[]) {
    if (player.y > 0.04 || (!gaitMove.has(player.move) && !guardMove.has(player.move))) return 0;
    const speed = Math.hypot(player.vx, player.vz);
    let amount = 0;
    for (const other of others) {
      if (other.slot === player.slot || other.y > 0.32) continue;
      const x = other.x - player.x;
      const z = other.z - player.z;
      const gap = Math.hypot(x, z);
      if (gap >= 0.87) continue;
      const closing =
        (x * (player.vx - other.vx) + z * (player.vz - other.vz)) / Math.max(gap, 0.1);
      amount = Math.max(amount, smooth((0.87 - gap) / 0.36) * smooth((closing + 0.35) / 1.35));
    }
    return amount * (1 - 0.25 * smooth((speed - 2) / 3));
  }

  nearBall(ball: THREE.Vector3, reach = 1.16) {
    const chest = this.chest.getWorldPosition(new THREE.Vector3());
    return chest.distanceToSquared(ball) <= reach ** 2;
  }

  fitHands(other: CourtPlayer, weight: number, pair?: readonly [Side, Side]) {
    // Both palms approach their shared contact point. Keep the feet and the actor roots
    // where the game put them, and retain the authored hand orientations.
    const wrist = (player: CourtPlayer, side: Side) =>
      player.arms[side][2].getWorldPosition(new THREE.Vector3());
    const pairs = pair ? [pair] : sides.flatMap((a) => sides.map((b) => [a, b] as const));
    const combinations = pairs.map(([a, b]) => {
      const l = wrist(this, a),
        r = wrist(other, b);
      return { a, b, gap: l.distanceToSquared(r), center: l.lerp(r, 0.5) };
    });
    const { a, b, gap, center } = combinations.reduce((best, p) => (p.gap < best.gap ? p : best));
    if (gap > 1.15 ** 2) return;
    fitLimb(this.arms[a], center, weight, 0.4, (bone) => this.keepRotation(bone));
    fitLimb(other.arms[b], center, weight, 0.4, (bone) => other.keepRotation(bone));
  }

  leanInto(other: CourtPlayer, weight: number) {
    const here = this.chest.getWorldPosition(new THREE.Vector3());
    const there = other.chest.getWorldPosition(new THREE.Vector3());
    const toward = there.sub(here).setY(0);
    const distance = toward.length();
    if (distance < 0.32 || distance > 0.9) return;
    const amount = Math.min(0.19, (distance - 0.32) * 0.47) * weight;
    this.pitchToward(Math.atan2(toward.z, toward.x), amount);
  }

  pitchToward(bearing: number, amount: number) {
    if (!amount) return;
    const axis = new THREE.Vector3(Math.sin(bearing), 0, -Math.cos(bearing));
    const bend = new THREE.Quaternion().setFromAxisAngle(axis, amount);
    const world = bend.multiply(this.spine.getWorldQuaternion(new THREE.Quaternion()));
    this.keepRotation(this.spine);
    this.spine.quaternion.copy(
      this.spine.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world),
    );
    this.spine.updateWorldMatrix(false, true);
  }

  dispose() {
    this.appearanceHead.dispose();
    this.animation.dispose();
    const rigs = new Set<THREE.Skeleton>();
    this.model.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) rigs.add(node.skeleton);
    });
    for (const rig of rigs) rig.dispose();
  }
}

const bodyContacts = new Set([
  'screened-off',
  'screen-hit',
  'take-charge',
  'charge',
  'chest-bump',
  'shooting-foul',
]);

/** Fit the arm phase to the bounce clock the engine publishes. */
function dribblePose(player: RenderPlayer, history?: FootHistory): Dribble | null {
  const bounce = player.dribble;
  if (!bounce) return null;
  const previous = history?.(Math.floor(bounce.push) - 1, player.slot) as RenderPlayer | undefined;
  const entry = previous?.id === player.id && !previous.dribble;
  return {
    ...bounce,
    entry,
    transfer: player.transfer,
  };
}

const ballContests = new Set([
  'block',
  'block-chase',
  'contest',
  'rebound-tip',
  'tip-in',
  'tip-off-jump',
  'save-ball',
]);
const jumpShots = new Set(['jumper', 'three', 'pull-up', 'fadeaway', 'hook']);
const dunks = new Set(['dunk-one-hand', 'dunk-two-hand', 'dunk-alley-oop']);
const oneHandFinishes = new Set(['floater', 'layup', 'reverse-layup', 'finger-roll', 'putback']);
const twoHandCatches = new Set([
  'catch',
  'catch-low',
  'catch-shoot',
  'catch-high',
  'catch-alley-oop',
  'dunk-alley-oop',
  'putback',
  'gather-ball',
  'rebound-jump',
  'rebound-rise',
  'rebound-secure',
]);
const passes = new Set([
  'chest-pass',
  'bounce-pass',
  'overhead-pass',
  'lob-pass',
  'no-look-pass',
  'behind-back-pass',
  'dribble-pass',
  'side-pass',
  'outlet-pass',
  'entry-pass',
  'alley-oop-throw',
]);
const passBlendTicks = 5;
const shotFollowThrough = 6;
const stealDef = HOOPS_MOVES['steal-reach'];
const stealCue = stealDef.markers!.contact!;
const stealWindow = stealDef.reach![0];

export function shotReleasePoint(
  ball: BallFrame<string>,
  at: number,
  holder: number,
  read: (tick: number) => BallFrame<string> | undefined,
) {
  let start = ball;
  for (let t = at - 1; t >= at - shotFollowThrough; t--) {
    const previous = read(t);
    if (!previous) return;
    if (previous.segment !== ball.segment)
      return previous.holder === holder ? new THREE.Vector3(start.x, start.y, start.z) : undefined;
    start = previous;
  }
}

function gripEntryWeight(
  holder: number,
  at: number,
  tick: number,
  read: (tick: number) => BallFrame<string> | undefined,
) {
  const settleTicks = 5;
  for (let t = at - 1; t >= at - settleTicks; t--) {
    const previous = read(t);
    if (!previous) break;
    if (previous.holder !== holder) return smooth((tick - t - 1) / settleTicks);
  }
  return 1;
}

function contactWeight(move: string, cursor: number) {
  const cue = defs[move].markers?.contact;
  if (cue === undefined) return 0;
  const start = Math.max(0, cue - 5);
  return smooth((cursor - start) / Math.max(1, cue - start)) * (1 - smooth((cursor - cue - 3) / 9));
}

function handFor(anchor: keyof typeof ANCHORS, dir: number) {
  const { hand } = ANCHORS[anchor];
  if (dir >= 0 || hand === 'both' || anchor.startsWith('dribble-top')) return hand;
  return hand === 'left' ? 'right' : 'left';
}

export class BasketballPlayers extends BoxPlayers {
  /** Resolves once the live models and their animations are ready to draw. */
  readonly ready: Promise<boolean>;
  private readonly actors: CourtPlayer[] = [];
  private readonly labels = new JerseyLabels();
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private readonly finishes = new BasketballFinishBank();
  private readonly appearance: BoxStyle;
  private warmHolder?: string;
  private extraWarmups = 0;
  private nextWarmup = 0;
  private loadingLook = false;
  private size = 1;
  private disposed = false;
  private rigReady = false;
  private readonly bodyProfiles = new Map<
    string,
    BasketballBody & { styleIndices: StyleIndices }
  >();
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private readonly bounds = new THREE.Sphere();
  private instances?: SkinnedInstanceDraws;
  private heads?: PlayerHeadLibrary;

  constructor(style: BoxStyle) {
    super(style);
    this.appearance = { ...style, colors: [...style.colors], heights: [...style.heights] };
    const loader = new GLTFLoader();
    this.ready = Promise.allSettled([
      loader.loadAsync(basketballRig.model),
      loader.loadAsync(basketballRig.clips),
      loadJerseyDigits(),
    ])
      .then(([model, clips, jerseyDigits]) => {
        if (model.status === 'rejected') throw model.reason;
        const source = model.value.scene;
        if (this.disposed || clips.status === 'rejected') {
          source.traverse((node) => {
            if (!(node instanceof THREE.Mesh)) return;
            node.geometry.dispose();
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
              for (const value of Object.values(material))
                if (value instanceof THREE.Texture) value.dispose();
              material.dispose();
            }
          });
          if (clips.status === 'rejected') throw clips.reason;
          return false;
        }
        const digits = jerseyDigits.status === 'fulfilled' ? jerseyDigits.value : undefined;
        for (const clip of clips.value.animations) this.clips.set(clip.name, clip);
        for (const [name, source] of basketballClipSources()) {
          packedClip(this.clips, name);
          if (source.mirror) packedClip(this.clips, name, true);
        }
        const sourceMaterials = new Set<THREE.Material>();
        source.traverse((node) => {
          if (node.userData.defaultVisible === false) node.visible = false;
          if (node instanceof THREE.Mesh)
            for (const material of Array.isArray(node.material) ? node.material : [node.material])
              sourceMaterials.add(material);
        });
        const uniform = [...sourceMaterials].find(
          (material): material is THREE.MeshStandardMaterial =>
            material instanceof THREE.MeshStandardMaterial && material.name === 'buni',
        )?.map;
        const cloth = digits && uniform && cleanBasketballJersey(uniform) ? uniform : undefined;
        const authoredHeads = prepareBasketballSkin(source);
        this.heads = new PlayerHeadLibrary('basketball', authoredHeads);
        const influences = safeSkinningInfluences(source, basketballSkinningInfluences);
        const extent = modelBounds(source);
        this.size = extent.max.y - extent.min.y;
        const floor = -extent.min.y;
        for (let i = 0; i < style.colors.length; i++) {
          const actor = new CourtPlayer(
            source,
            influences,
            this.heads,
            floor,
            digits,
            cloth,
            this.labels.texture,
          );
          actor.setColor(this.appearance.colors[i]);
          actor.root.scale.setScalar(this.appearance.heights[i] / this.size);
          actor.root.visible = false;
          this.actors.push(actor);
          this.group.add(actor.root);
        }
        if (this.actors[0])
          this.instances = this.actors[0].appearanceHead.withoutFallback(() =>
            SkinnedInstanceDraws.create(
              this.group,
              this.actors[0],
              this.actors.length,
              'basketball-shared-player-draws',
              influences,
            ),
          );
        for (const material of sourceMaterials) material.dispose();
        this.rigReady = true;
        return true;
      })
      .catch((error: unknown) => {
        if (!this.disposed) console.error('Could not load the basketball player rig', error);
        return false;
      });
  }

  get prepared() {
    return this.rigReady;
  }

  profiles(bodies: readonly BasketballBody[]) {
    for (const body of bodies)
      this.bodyProfiles.set(body.id, {
        ...body,
        styleIndices: styleIndices(body.styles ?? generateBasketballStyles(body.id)),
      });
    this.labels.add(bodies);
  }

  /** Anticipate a small number of likely next gathers on a paint entry; a forecast never
   * chooses the live move. The worker still sends the actual performance at gather time. */
  private warmRimLooks(
    p: RenderPlayer,
    peers: readonly RenderPlayer[],
    body: BasketballBody,
    end: number,
  ) {
    const { styles, dunkRating, layupRating } = body;
    if (!styles || dunkRating === undefined || layupRating === undefined || p.finishVariant) return;
    this.finishes.warm(styles.dunk);
    this.finishes.warm(styles.layup);
    const now = performance.now();
    if (this.loadingLook || this.extraWarmups >= 2 || now < this.nextWarmup) return;
    this.nextWarmup = now + 650;
    const profile = { dunk: styles.dunk, layup: styles.layup, dunkRating, layupRating };
    const facing = Math.atan2(-p.z, end * HOOP_X - p.x);
    const [forward, across] = toLocal(p.vx, p.vz, facing);
    const angle = (Math.atan2(across, forward) * 180) / Math.PI;
    const speed = Math.hypot(forward, across),
      driving = speed > 1.5;
    const hand = p.z * end > 0 ? 'left' : 'right';
    let distance = Infinity;
    for (const other of peers)
      if (p.slot < 5 !== other.slot < 5)
        distance = Math.min(distance, Math.hypot(other.x - p.x, other.z - p.z));
    const gripRoom = Math.max(0, distance - 1);
    const dunk = dunkFamily(profile, driving, gripRoom < 0.5);
    const layup =
      p.x * end > HOOP_X && Math.abs(p.z) < 2.5 ? 'reverse-layup' : layupFamily(profile, driving);
    for (const move of dunkRating >= layupRating ? [dunk, layup] : [layup, dunk]) {
      const pick = chooseFinishTake(
        move,
        profile,
        p.id,
        p.instance + 1,
        driving,
        hand,
        gripRoom,
        angle,
        speed,
      );
      if (!pick || this.finishes.has(pick.variant)) continue;
      const request = this.finishes.warm(pick.variant);
      if (!request) continue;
      this.extraWarmups++;
      this.loadingLook = true;
      void request.finally(() => {
        this.loadingLook = false;
      });
      break;
    }
  }

  cutExitFoot(player: HoopsPlayerFrame, cursor: number) {
    if (!basketballCutMoves.has(player.move)) return;
    const styles = this.bodyProfiles.get(player.id)?.styleIndices ?? defaultStyleIndices;
    const take = playerTake(
      player.move,
      player.dir,
      player.instance,
      player.id,
      styles,
      player.dribble?.hand,
    );
    if (take)
      return basketballCutExitFoot(take.clip, clipTime(defs[player.move], cursor), take.mirror);
  }

  override draw<M extends string, S extends string>(
    before: BaseFrame<M, S>,
    now: BaseFrame<M, S>,
    k: number,
    history?: FootHistory,
    lineupTime?: number,
    openingTip = false,
    ballHistory?: (tick: number) => HoopsFrame['ball'] | undefined,
  ) {
    if (!this.rigReady) return;
    super.draw(before, now, k);
    this.showBall(lineupTime === undefined);
    const tick = mix(before.tick, now.tick, k);
    const aBall = before.ball;
    const bBall = now.ball;
    const continuousDribble =
      aBall.state === 'dribble' &&
      bBall.state === 'dribble' &&
      aBall.controller === bBall.controller;
    const leavesGrip =
      aBall.holder >= 0 &&
      bBall.holder < 0 &&
      (bBall.state === 'pass' ||
        bBall.state === 'shot' ||
        (bBall.state === 'dribble' && aBall.holder === bBall.controller));
    const gathers = bBall.holder >= 0 && aBall.holder < 0;
    const court: BaseFrame<M, S> &
      Partial<
        Pick<
          HoopsFrame,
          | 'attack'
          | 'action'
          | 'contacts'
          | 'handContact'
          | 'inbound'
          | 'phase'
          | 'shooter'
          | 'freeThrow'
        >
      > = now;
    const tipRelease = openingTip && aBall.state === 'dead' && bBall.state === 'dead';
    const touched = aBall.holder < 0 && court.handContact?.at === now.tick;
    const handover =
      (leavesGrip || gathers || tipRelease || touched) &&
      Math.hypot(aBall.x - bBall.x, aBall.y - bBall.y, aBall.z - bBall.z) < 0.42;
    const useBefore = k < 1 && (aBall.segment === bBall.segment || continuousDribble || handover);
    const ball = useBefore ? aBall : bBall;
    const freeThrowSetup =
      (k < 1 ? (before as typeof court).phase : court.phase) === 'free-throw' &&
      ball.state === 'dead';
    const ballTick = useBefore ? before.tick : now.tick;
    const ballAction = (useBefore ? (before as typeof court) : court).action;
    const shownCourt = useBefore ? (before as typeof court) : court;
    // A reach is posed on the tick the worker met the ball, even when a deflection replaces
    // the flight or a new reaction move begins while the ball is already leaving.
    const contactCourt = k < 1 ? (before as typeof court) : court;
    const handContact = contactCourt.handContact;
    const freeThrowState = shownCourt.freeThrow;
    const inboundState = shownCourt.inbound;
    const ballAt = (at: number) =>
      at === before.tick ? aBall : at === now.tick ? bBall : ballHistory?.(at);
    const gripEntered = (slot: number) =>
      ballAction?.by === slot && (ballAction.phase === 'secure' || ballAction.phase === 'recover')
        ? smooth((tick - ballAction.at) / 5)
        : gripEntryWeight(slot, ballTick, tick, ballAt);
    const releaseGrip = (
      p: RenderPlayer,
      kind: 'pass' | 'shot',
      clipAge: number,
      duration: number,
    ) => {
      const played =
        ballAction?.kind === kind && ballAction.phase === 'flight' ? ballAction : undefined;
      if (played && (played.by !== p.slot || played.instance !== p.instance)) return;
      const age = played ? tick - played.at : clipAge;
      if (age < 0 || age >= duration) return;
      const point = played
        ? new THREE.Vector3(...played.source)
        : shotReleasePoint(ball, ballTick, p.slot, ballAt);
      if (!point) return;
      const anchor = played?.anchor ?? defs[p.move].ball?.at(-1)?.[1];
      const hand =
        p.move === 'outlet-pass'
          ? 'right'
          : anchor && anchor in ANCHORS
            ? handFor(anchor as keyof typeof ANCHORS, played?.side ?? p.dir)
            : 'both';
      return { point, hand, fade: 1 - smooth(age / duration) } as const;
    };
    const possessionSlot = ball.controller >= 0 ? ball.controller : ball.holder;
    const holderId = now.players[possessionSlot]?.id;
    if (this.warmHolder !== holderId) {
      this.warmHolder = holderId;
      this.extraWarmups = 0;
    }
    const ballPos = this.ballMesh.position;
    if (useBefore && aBall.segment !== bBall.segment)
      this.offsetBall(
        new THREE.Vector3(
          mix(aBall.x, bBall.x, k),
          mix(aBall.y, bBall.y, k),
          mix(aBall.z, bBall.z, k),
        ).sub(ballPos),
      );
    const poseHistory: BasketballPoseHistory = (at, slot) => {
      if (at === now.tick) return now.players[slot];
      if (at === before.tick) return before.players[slot];
      return history?.(at, slot);
    };
    // The projected landing point is known well before a lob or rebound reaches the hands.
    if (
      (ball.state === 'pass' || ball.state === 'shot') &&
      Math.hypot(Math.abs(ball.landX ?? ball.x) - HOOP_X, ball.landZ ?? ball.z) < 3
    ) {
      const move = ball.state === 'pass' ? 'dunk-alley-oop' : 'putback';
      for (const take of catchFinishes) if (take.move === move) this.finishes.warm(take.id);
    }
    let heldAt: THREE.Vector3 | undefined;
    const posed: {
      frame: RenderPlayer;
      cursor: number;
      weight: number;
      dribble: Dribble | null;
      outgoing: Dribble | null;
      nextDribble: Dribble | null;
      dribbleWeight: number;
      shielding: boolean;
      holdWeight: number;
      atFreeThrowLine: boolean;
    }[] = [];
    const currentPlayers: readonly RenderPlayer[] = now.players;
    const previousPlayers: readonly RenderPlayer[] = before.players;
    const previousCourt: BaseFrame<M, S> & Partial<Pick<HoopsFrame, 'contacts'>> = before;
    const contacts = k < 1 ? previousCourt.contacts : court.contacts;
    for (const p of currentPlayers) {
      const a = previousPlayers[p.slot] ?? p;
      const actor = this.actors[p.slot];
      const box = super.body(p.slot);
      box.visible = false;
      actor.root.visible = true;
      actor.root.position.copy(box.position);
      actor.root.rotation.y = box.rotation.y;
      const same = a.id === p.id && a.instance === p.instance && a.move === p.move;
      const starts = p.blend;
      const departure =
        k < 1 &&
        a.id === p.id &&
        starts?.start === now.tick &&
        starts.from === a.move &&
        starts.instance === a.instance &&
        starts.dir === a.dir
          ? starts
          : null;
      const shown =
        departure ||
        (a.id === p.id && ((!same && tick < p.since) || (same && a.dir !== p.dir && k < 1)))
          ? a
          : p;
      const cursor = departure
        ? mix(a.cursor, departure.cursor, k)
        : same && a.dir === p.dir
          ? mix(a.cursor, p.cursor, k)
          : shown.cursor;
      const [forward, right] = localVelocity(a);
      const endVelocity = departure?.vel ?? (same && a.dir === p.dir ? localVelocity(p) : null);
      const vel: Blend<string>['vel'] =
        k < 1 && endVelocity
          ? [mix(forward, endVelocity[0], k), mix(right, endVelocity[1], k)]
          : localVelocity(shown);
      const live = shownCourt.phase === 'live';
      const layers = basketballPoseLayers(shown, cursor, vel, tick, poseHistory, live);
      const spin = layers.find((layer) => layer.from === 'spin-move');
      if (spin) {
        const yaw = dribbleSpinYaw(spin.cursor, spin.dir);
        actor.root.rotation.y +=
          spin.at === undefined ? yaw : Math.atan2(Math.sin(yaw), Math.cos(yaw)) * spin.weight;
      }
      const weight = layers[0].weight;
      const holdWeight = layers.reduce(
        (sum, layer) => sum + (defs[layer.from].kind === 'loop' ? layer.weight : 0),
        0,
      );
      const profile = this.bodyProfiles.get(shown.id);
      const styles = profile?.styleIndices ?? defaultStyleIndices;
      const attackEnd = profile && (court.attack?.[profile.school] ?? Math.sign(shown.x));
      if (
        possessionSlot === shown.slot &&
        profile &&
        attackEnd &&
        Math.hypot(shown.x - attackEnd * HOOP_X, shown.z) < 6.5
      )
        this.warmRimLooks(shown, currentPlayers, profile, attackEnd);
      actor.setIdentity(shown.id, profile?.appearance);
      this.labels.set(actor.jerseyPrint, shown.id, shown.number);
      actor.setBody(profile, this.appearance.heights[p.slot], this.size);
      if (lineupTime !== undefined) {
        actor.lineup(lineupTime, p.slot, this.clips);
        continue;
      }
      const defending = possessionSlot >= 0 && p.slot < 5 !== possessionSlot < 5;
      const brace = freeThrowSetup
        ? 0
        : defending
          ? defensiveBrace(p, layers, before.players, now.players, k)
          : actor.brace(shown, now.players);
      const dribble =
        ball.state === 'dribble' && ball.controller === p.slot
          ? dribblePose(useBefore ? a : p, poseHistory)
          : null;
      const nextDribble =
        dribble &&
        useBefore &&
        continuousDribble &&
        (a.dribble?.push !== p.dribble?.push || a.transfer !== p.transfer || a.move !== p.move)
          ? dribblePose(p, poseHistory)
          : null;
      const atFreeThrowLine =
        freeThrowSetup && ball.holder === p.slot && freeThrowState?.shooter === p.slot;
      const deadBallWalk = freeThrowSetup || shownCourt.phase === 'set';
      const carry =
        !atFreeThrowLine &&
        ball.holder === p.slot &&
        (court.inbound?.by === p.slot || ball.state === 'dead');
      const beforePickup =
        shown.move === 'pick-up-dribble' && ball.holder === p.slot
          ? (poseHistory(shown.since - 1, p.slot) as RenderPlayer | undefined)
          : undefined;
      const outgoing =
        beforePickup?.id === shown.id && beforePickup.dribble
          ? dribblePose(beforePickup, poseHistory)
          : carry && shown.move === 'pick-up-dribble'
            ? dribblePose(shown, poseHistory)
            : null;
      const controlsBall = ball.holder === p.slot || dribble !== null;
      // The recovery ends with the ball in both hands. Ease into the bounce along with the pose.
      const dribbleWeight =
        1 -
        layers
          .slice(1)
          .reduce((sum, layer) => sum + (layer.from === 'dive-loose-ball' ? layer.weight : 0), 0);
      const gait = gaitSample(shown, tick);
      const parts = samples(
        shown,
        layers,
        tick,
        brace,
        controlsBall,
        atFreeThrowLine ? tick - (freeThrowState?.receivedAt ?? tick) : undefined,
        deadBallWalk,
        styles,
        this.finishes,
        history,
      );
      if (gait) {
        const clip = packedClip(this.clips, gait.clip, gait.mirror);
        for (const part of parts) part.weight *= 1 - gait.weight;
        parts.push({
          clip: gait.clip,
          mirror: gait.mirror,
          tick: gait.seconds,
          length: clip.duration,
          weight: gait.weight,
        });
      }
      const weightShift = actor.pose(parts, this.clips, {
        finishes: this.finishes,
        player: shown,
        cursor,
        tick,
        bounce: dribble ?? outgoing ?? null,
        pressure: dribble ? dribblePressure(p, previousPlayers, currentPlayers, k) : 0,
        carry,
        dribbleWeight,
        styles,
        layers,
      });
      if (dribble && spin) actor.spinDribbleArms(layers, this.clips);
      const facing = -box.rotation.y;
      const [ballForward, ballRight] = toLocal(
        ballPos.x - actor.root.position.x,
        ballPos.z - actor.root.position.z,
        facing,
      );
      const ballAngle = Math.atan2(ballRight, Math.max(0.85, ballForward));
      if (live && holdWeight > 0 && !carry) {
        const travel = layers.reduce(
          (sum, layer) =>
            sum + (gaitMove.has(layer.from) || layer.from === 'slide' ? layer.weight : 0),
          0,
        );
        const guard = layers.reduce(
          (sum, layer) => sum + (guardTravel.has(layer.from) ? layer.weight : 0),
          0,
        );
        const recent = poseHistory(Math.floor(tick) - 5, p.slot);
        const pastVelocity =
          recent?.id === shown.id
            ? ([recent.vx, recent.vz] as const)
            : ([shown.vx, shown.vz] as const);
        const angles = basketballTravelAngles(
          vel,
          toLocal(...pastVelocity, facing),
          facing - (recent?.id === shown.id ? recent.facing : facing),
          guard,
        );
        const watch =
          controlsBall || ball.state === 'dead'
            ? 0
            : -THREE.MathUtils.clamp(ballAngle, -1.15, 1.15) *
              smooth((11 - Math.hypot(ballForward, ballRight)) / 7) *
              (0.45 + 0.55 * (1 - travel));
        actor.travelPose(angles, travel * (1 - brace), watch * holdWeight, guard);
      }
      const shielding = ball.holder === p.slot && actor.shieldBall(layers);
      for (const layer of layers) {
        if (!isDriveMove(layer.from) || layer.weight <= 0) continue;
        const frame =
          layer.at === undefined
            ? shown
            : (poseHistory(layer.at, p.slot) as RenderPlayer | undefined);
        const hit = frame?.driveReaction;
        if (
          hit &&
          frame.id === shown.id &&
          frame.move === layer.from &&
          frame.instance === layer.instance &&
          hit.since === frame.since
        ) {
          const pitch = basketballDriveLean(layer.from, layer.cursor, hit) * layer.weight;
          actor.pitchToward(hit.bearing, pitch);
        }
      }
      for (const layer of layers)
        if (layer.weight > 0)
          actor.guardArms(layer.from, layer.dir, layer.cursor, layer.weight, ballAngle, this.clips);
      if (history && actor.root.position.y <= 0.04) {
        const targets = new Map<Side, { pos: THREE.Vector3; weight: number }>();
        const addTarget = (foot: Side, pos: THREE.Vector3, weight: number) => {
          if (weight <= 0) return;
          const target = targets.get(foot);
          if (target) {
            target.pos.addScaledVector(pos, weight);
            target.weight += weight;
          } else targets.set(foot, { pos: pos.multiplyScalar(weight), weight });
        };
        const gaitWeight = (1 - brace) * (1 - weightShift);
        if (gait) {
          for (const { foot, pos, weight } of gaitTransitionFeet(
            gait,
            poseHistory,
            shown,
            p.slot,
            actor.root.scale.y,
          ))
            addTarget(foot, pos, weight * gaitWeight);
        }
        for (const layer of layers) {
          if (layer.weight <= 0) continue;
          const at = layer.at ?? tick;
          const planted = layer.at === undefined ? shown : history(at, p.slot);
          if (
            !planted ||
            planted.id !== shown.id ||
            planted.instance !== layer.instance ||
            planted.move !== layer.from ||
            planted.dir !== layer.dir
          )
            continue;
          if (basketballCutMoves.has(layer.from)) {
            if (!controlsBall && layer.at === undefined && dribbleOnly.has(layer.from)) continue;
            const hand = dribbleHand(planted as RenderPlayer, history, p.slot);
            const take = playerTake(
              layer.from,
              layer.dir,
              layer.instance,
              planted.id,
              styles,
              hand,
            );
            if (take) {
              for (const { foot, pos, weight } of basketballCutFootTargets(
                history,
                planted,
                p.slot,
                at,
                actor.root.scale.y,
                take,
                layer.cursor,
              ))
                addTarget(foot, pos, weight * layer.weight * (1 - brace));
            }
            continue;
          }
          for (const foot of basketballFootTargets(
            history,
            planted,
            p.slot,
            layer.cursor,
            at,
            actor.root.scale.y,
            layer.vel,
            deadBallWalk,
          )) {
            const part = foot.weight * layer.weight * (1 - (gait?.weight ?? 0)) * gaitWeight;
            addTarget(foot.foot, foot.pos, part);
          }
        }
        for (const [foot, target] of targets)
          actor.plantFoot(foot, target.pos.divideScalar(target.weight), Math.min(1, target.weight));
      }
      if (dribble) {
        const grounded = layers.reduce(
          (sum, layer) => sum + (dribbleBeat(layer.from) ? layer.weight : 0),
          0,
        );
        actor.finishDribblePose(
          grounded,
          Math.max(grounded, 1 - smooth((Math.hypot(...vel) - 0.5) / 2.6)),
        );
      }
      posed[p.slot] = {
        frame: shown,
        cursor,
        weight,
        dribble,
        outgoing,
        nextDribble,
        dribbleWeight,
        shielding,
        holdWeight,
        atFreeThrowLine,
      };
    }
    if (lineupTime !== undefined) return;
    const radius = this.appearance.ball.radius;
    const freeBall =
      ball.holder < 0 &&
      (ball.state === 'loose' ||
        ball.state === 'pass' ||
        ball.state === 'rim' ||
        ball.state === 'shot');
    for (const {
      frame: p,
      cursor,
      weight,
      dribble,
      outgoing,
      nextDribble,
      dribbleWeight,
      shielding,
      holdWeight,
      atFreeThrowLine,
    } of posed) {
      const actor = this.actors[p.slot];
      if (p.move === 'set-screen' && contacts?.length) {
        let brace = 0;
        let peer = -1;
        for (const pair of contacts) {
          if (
            pair.kind !== 'screen' ||
            pair.screener !== p.slot ||
            pair.reactedAt === null ||
            pair.reactedAt > tick
          )
            continue;
          const defender = posed[pair.defender];
          if (!defender) continue;
          const live = court.contacts?.find(
            (next) =>
              next.kind === 'screen' && next.screener === p.slot && next.defender === pair.defender,
          );
          const previous = previousPlayers[pair.defender];
          const contactAge =
            defender.frame.move === 'screened-off' && defender.frame.partner === p.slot
              ? defender.cursor
              : !live && previous?.move === 'screened-off' && previous.partner === p.slot
                ? previous.cursor
                : null;
          if (contactAge === null) continue;
          const impact = mix(pair.impact, live?.impact ?? pair.impact, k);
          const strength = Math.min(1, impact / 4) * (live ? 1 : 1 - k);
          const response = contactWeight('screened-off', contactAge) * strength;
          if (response > brace) [brace, peer] = [response, pair.defender];
        }
        if (peer >= 0) actor.leanInto(this.actors[peer], brace * weight * 0.6);
      }
      if (posed[p.partner] && p.partner !== p.slot) {
        const other = posed[p.partner];
        const peer = this.actors[p.partner];
        if (bodyContacts.has(p.move)) actor.leanInto(peer, contactWeight(p.move, cursor) * weight);
        const contact = contactWeight(p.move, cursor) * Math.min(weight, other.weight);
        if (p.move === 'help-up' && other.frame.move === 'helped-up') actor.fitHands(peer, contact);
        if (p.move === 'high-five' && other.frame.move === p.move && p.slot < p.partner)
          actor.fitHands(peer, contact, ['right', 'left']);
        if (
          (p.move === 'tie-up' && (ball.holder === p.partner || ball.holder < 0)) ||
          (p.move === 'take-hand-off' && ball.holder === p.partner)
        ) {
          if (actor.nearBall(ballPos)) {
            const reach = weight * smooth(cursor / 4);
            if (p.move === 'take-hand-off') actor.twoHandGrip(ballPos, radius, reach, 0);
            else actor.pullHands('both', ballPos, reach);
          }
        }
      }
      if (p.move === 'dive-loose-ball') {
        const held = ball.holder === p.slot;
        if (held || (ball.state === 'loose' && Math.hypot(p.x - ballPos.x, p.z - ballPos.z) < 2.1))
          heldAt = actor.diveFor(ballPos, cursor, held, radius) ?? heldAt;
        continue;
      }
      if (p.move === 'hand-off' && ball.holder === p.partner) {
        const transfer = defs[p.move].markers!.transfer!;
        const follow = weight * (1 - smooth((cursor - transfer) / 4));
        actor.twoHandGrip(ballPos, radius, follow, 0);
      }
      const freeThrow = p.move === 'free-throw';
      const feedArrival = (freeThrowState?.official ?? inboundState?.official)?.arrivesAt;
      const recipient = freeThrowState?.shooter ?? inboundState?.by;
      if (p.slot === recipient && feedArrival !== undefined && ball.holder < 0) {
        const reach = smooth((tick - feedArrival + 11) / 11);
        if (reach > 0) actor.twoHandGrip(ballPos, radius, reach, 0);
      }
      if (dunks.has(p.move)) {
        const { leave, release, secure } = defs[p.move].markers!;
        const authored = !!(
          p.finishVariant && this.finishes.plays(p.finishVariant, p.id, p.instance, p.since)
        );
        const hand = authored && p.finishHand === 'left' ? 'left' : 'right';
        const singleHand =
          authored && p.finishHand ? p.finishHand !== 'both' : p.move === 'dunk-one-hand';
        if (ball.holder === p.slot) {
          // Regular dunks gather in both hands before the lift. The alley-oop starts
          // with an airborne catch, then goes straight up into the two-handed finish.
          const raise = secure === undefined ? smooth((cursor - leave!) / 15) : gripEntered(p.slot);
          const gather = 1 - raise;
          const contact =
            gather > 0
              ? actor.twoHandGrip(ballPos, radius, gather, secure === undefined ? gather : 0)
              : ballPos;
          const releaseBlend = smooth((cursor - release! + 7) / 7);
          const target = contact
            .clone()
            .lerp(
              actor.ballSocket(singleHand ? hand : 'both'),
              Number(authored) * raise * (1 - releaseBlend),
            );
          const grip = actor.dunkGrip(target, singleHand ? raise : 0, raise, hand);
          heldAt = contact.clone().lerp(grip, raise * (1 - releaseBlend));
          continue;
        }
        if (ball.state === 'shot' && shownCourt.shooter === p.slot) {
          const grip = releaseGrip(p, 'shot', cursor - release!, shotFollowThrough);
          if (grip) actor.dunkGrip(grip.point, singleHand ? 1 : 0, grip.fade, hand);
          continue;
        }
      }
      const passRelease = passes.has(p.move) ? defs[p.move].markers?.release : undefined;
      if (passRelease !== undefined && ball.state === 'pass') {
        const grip = releaseGrip(p, 'pass', cursor - passRelease, passBlendTicks);
        if (grip) {
          const follow = weight * grip.fade;
          if (grip.hand === 'both') actor.twoHandGrip(grip.point, radius, follow, 0);
          else actor.pullHands(grip.hand, grip.point, follow, 0.67);
        }
      }
      if (
        ball.state === 'shot' &&
        shownCourt.shooter === p.slot &&
        (freeThrow || jumpShots.has(p.move) || oneHandFinishes.has(p.move))
      ) {
        const release = defs[p.move].markers!.release!;
        const grip = releaseGrip(p, 'shot', cursor - release, shotFollowThrough);
        if (grip)
          actor.pullHands(
            grip.hand,
            grip.point,
            weight * grip.fade,
            0.43,
            freeThrow ? 0 : holdWeight,
          );
        continue;
      }
      if (ball.holder === p.slot && ball.anchor && ball.anchor in ANCHORS) {
        const hand =
          p.move === 'outlet-pass' &&
          ball.anchor !== 'two-hands-chest' &&
          ball.anchor !== 'overhead'
            ? 'right'
            : handFor(ball.anchor as keyof typeof ANCHORS, p.dir);
        if (p.move === 'scoop-loose-ball') {
          const secure = HOOPS_MOVES['scoop-loose-ball'].markers!.secure!;
          const lift = smooth((cursor - secure + 4) / 9) * (1 - smooth((cursor - secure - 7) / 4));
          heldAt = actor.scoopGrip(ballPos, radius, lift);
          continue;
        }
        if (p.move === 'catch-shoot') {
          // Secure the pass in both hands before the shot moves into its set point.
          heldAt = actor.twoHandGrip(ballPos, radius, 1, gripEntered(p.slot));
          continue;
        }
        if (p.move === 'catch-alley-oop') {
          heldAt = actor.twoHandGrip(ballPos, radius, 1, gripEntered(p.slot));
          continue;
        }
        if (p.move === 'free-throw-routine') {
          const bounce = freeThrowBounce(
            this.bodyProfiles.get(p.id)?.styleIndices.freeThrow ?? defaultStyleIndices.freeThrow,
            cursor,
          );
          const pocket = actor.ballSocket('both');
          if (bounce > 0) {
            // The hand lets go during the filmed dribble. Keep the guide hand in the authored pose.
            const drop = actor.root.localToWorld(new THREE.Vector3(0.48, radius, 0.21));
            drop.y = radius;
            heldAt = pocket.lerp(drop, bounce);
          } else {
            heldAt = actor.twoHandGrip(pocket, radius, 1, 0);
          }
          continue;
        }
        if (atFreeThrowLine && (p.move === 'idle' || p.move === 'walk')) {
          const settle = smooth((tick - (freeThrowState?.receivedAt ?? tick)) / 14);
          heldAt = actor.twoHandGrip(ballPos, radius, 1, settle);
          continue;
        }
        if (freeThrow) {
          const release = defs['free-throw'].markers!.release!;
          // Match the ball to the filmed lift, then meet the simulation's launch point.
          const lift = smooth((cursor - 15) / 14);
          const launch = smooth((cursor - (release - 8)) / 8);
          heldAt = actor.shootingGrip(
            ballPos,
            hand === 'left' ? 'left' : 'right',
            lift,
            launch,
            radius,
          );
          continue;
        }
        if (oneHandFinishes.has(p.move)) {
          const { leave, secure, release } = defs[p.move].markers!;
          const authored = !!(
            p.finishVariant && this.finishes.plays(p.finishVariant, p.id, p.instance, p.since)
          );
          const finishHand = authored && p.finishHand ? p.finishHand : p.dir < 0 ? 'left' : 'right';
          const extendFrom = secure ?? leave!;
          const extendUntil = Math.max(extendFrom + 1, release! - 5);
          const extension = smooth((cursor - extendFrom) / (extendUntil - extendFrom));
          heldAt = actor.finishingGrip(
            ballPos,
            finishHand === 'left' ? 'left' : 'right',
            extension,
            smooth((cursor - release! + 6) / 6),
            radius,
            Number(authored),
          );
          continue;
        }
        if (p.move === 'pick-up-dribble' && outgoing) {
          // Keep the visible bounce, then bring the second hand onto the ball
          // as the engine carries it into the chest pocket.
          const chest = defs[p.move].ball![0][0];
          const bringIn = smooth(cursor / chest);
          const at = Math.min(tick, p.since);
          const path = actor.dribblePath(ballPos, outgoing, at, radius, p.move, cursor);
          const contact = path.lerp(actor.clearBall(ballPos, 'both', radius), bringIn);
          actor.followBounce(outgoing.hand, contact, outgoing, at, 1 - bringIn);
          actor.pullHands('both', contact, bringIn, 0.67);
          heldAt = contact;
          continue;
        }
        if (jumpShots.has(p.move)) {
          const { leave, release } = defs[p.move].markers! as { leave: number; release: number };
          const lift = smooth((cursor - leave) / (release - leave));
          // Follow the filmed gather before easing to the worker's release point. Once the
          // shot is launched, the mesh already starts on the authoritative flight path.
          const launch = Math.max(1 - weight, smooth((cursor - (release - 7)) / 7));
          heldAt = actor.shootingGrip(
            ballPos,
            hand === 'left' ? 'left' : 'right',
            lift,
            launch,
            radius,
            holdWeight,
          );
          continue;
        }
        if (ball.anchor === 'overhead') {
          if (p.move === 'rebound-jump' || p.move === 'rebound-rise' || p.move === 'catch-high') {
            const { secure, land } = HOOPS_MOVES[p.move].markers!;
            const lower = smooth((cursor - secure!) / (land! - secure!));
            heldAt = actor.overheadCatchGrip(ballPos, radius, lower);
            continue;
          }
          if (p.move === 'idle' || p.move === 'triple-threat' || gaitMove.has(p.move)) {
            heldAt = actor.overheadCatchGrip(ballPos, radius, 1);
            continue;
          }
        }
        const chest = ball.anchor === 'two-hands-chest' || ball.anchor === 'triple-threat';
        const holding =
          p.move === 'stand-inbound' ||
          p.move === 'triple-threat' ||
          p.move === 'idle' ||
          gaitMove.has(p.move) ||
          p.move === 'catch' ||
          p.move === 'catch-low';
        const launch =
          passRelease === undefined
            ? 0
            : smooth((cursor - passRelease + passBlendTicks) / passBlendTicks);
        const handoff = p.move === 'hand-off' || p.move === 'take-hand-off';
        if ((chest && holding) || (passRelease !== undefined && hand === 'both') || handoff) {
          // Stay with the live release point as the ball goes from the hands onto its flight.
          const settle = handoff ? 0 : (1 - launch) * gripEntered(p.slot);
          heldAt = actor.twoHandGrip(ballPos, radius, 1, settle);
          continue;
        }
        const pocket = shielding ? actor.ripPocket(ballPos) : ballPos;
        // The worker publishes the ball center throughout a hold, including
        // loops that inherit the previous move's anchor. Fit the hands there
        // and ease out the clip-driven correction as the loop becomes visible.
        const contact =
          holdWeight >= 1
            ? ballPos
            : actor.clearBall(pocket, hand, radius).lerp(ballPos, holdWeight);
        actor.pullHands(hand, contact, 1, 0.67);
        if (ball.anchor === 'shot-set') {
          // The guide hand supports the gather and comes away as the ball moves into release.
          const release = defs[p.move]?.markers?.release ?? Infinity;
          actor.pullHands(
            hand === 'left' ? 'right' : 'left',
            contact,
            smooth((release - cursor) / 9) * 0.75,
          );
        }
        if (holdWeight < 1) {
          const socket = actor.ballSocket(hand);
          const fit = contact.clone().add(socket.sub(contact).clampLength(0, 0.16));
          heldAt = actor.clearBall(fit, hand, radius).lerp(ballPos, Math.max(holdWeight, launch));
        }
        continue;
      }
      if (dribble) {
        const hand = dribble.hand;
        const beat = dribbleBeat(p.move);
        const touch = dribbleContactWeight(dribble, tick);
        const path = actor.dribblePath(ballPos, dribble, tick, radius, p.move, cursor);
        if (nextDribble) {
          const next = now.players[p.slot];
          const lane = actor.dribblePath(
            ballPos,
            nextDribble,
            tick,
            radius,
            next.move,
            next.cursor,
          );
          path.lerp(lane, k);
        }
        if (dribble.transfer) {
          const { sending } = dribble.transfer;
          const { push, catch: receive } = transferGrip(dribble.transfer, tick);
          actor.bindDribbleContact(sending, path, push);
          actor.bindDribbleContact(hand, path, receive);
        } else if (beat && cursor < defs[p.move].markers!.release!) {
          const release = defs[p.move].markers!.release!;
          actor.bindDribbleContact(hand, path, smooth(cursor / release));
        } else if (dribbleWeight < 1) {
          path.lerp(actor.ballSocket('both'), 1 - dribbleWeight);
          actor.dribblePalm(hand, path, touch * dribbleWeight);
        } else if (defs[p.move].kind === 'loop' || p.move === 'retreat-dribble') {
          const age = tick - dribble.push;
          const entry = dribble.entry ? smooth(age / 6) : 1;
          const first = firstDribbleGrip(
            age,
            dribble.entry && age < 4 && ballAt(Math.floor(dribble.push) - 1)?.holder === p.slot,
          );
          if (first) {
            // The first bounce starts where both hands held the ball. Let the guide peel away
            // as the sending hand starts the push instead of releasing both hands on the cut.
            actor.pullHands(hand === 'left' ? 'right' : 'left', path, first.guide, 0.67, 1);
          }
          // Let the authored receiving arm settle before bringing back the
          // continuous bounce fit after a hand transfer.
          const weight = Math.max(
            first?.push ?? 0,
            entry * (p.move === 'retreat-dribble' ? 1 : holdWeight),
          );
          const palm = actor.followBounce(hand, path, dribble, tick, weight);
          if (touch > 0) path.lerp(palm, touch * weight);
        } else if (touch > 0) {
          actor.bindDribbleContact(hand, path, touch);
        }
        path.y = Math.max(radius, path.y);
        this.offsetBall(actor.clearDribbleBall(path, dribble, tick, radius).sub(ballPos));
      } else if (freeBall || ballContests.has(p.move)) {
        const def = defs[p.move];
        const contest = ballContests.has(p.move);
        const reach = def.reach?.[0];
        const cue =
          def.markers?.secure ??
          (contest
            ? (def.markers?.contact ?? (reach ? (reach.from + reach.to) / 2 : 5))
            : undefined);
        const saving = p.move === 'save-ball';
        if (cue === undefined || !actor.nearBall(ballPos, saving ? 1.55 : undefined)) continue;
        const atRim = contest && !saving;
        if (atRim && ballPos.y < actor.root.position.y + actor.root.scale.y * 1.48) continue;
        const start = reach?.from ?? Math.max(cue - 7, 0);
        const end = reach?.to ?? cue + 5;
        const into = smooth((cursor - start) / Math.max(1, cue - start));
        const out = 1 - smooth((cursor - cue) / Math.max(1, end - cue));
        const anchor = def.ball?.[0]?.[1];
        const hand = saving
          ? 'both'
          : anchor && anchor in ANCHORS
            ? handFor(anchor as keyof typeof ANCHORS, p.dir)
            : p.dir < 0
              ? 'left'
              : 'right';
        const receive =
          ballAction?.kind === 'pass' && ballAction.to === p.slot && ballAction.receive;
        const entry = receive && receive.move === p.move ? smooth((tick - receive.at) / 4) : 1;
        const reachWeight = into * out * entry * Math.max(weight, into);
        if (twoHandCatches.has(p.move) || saving) {
          actor.twoHandGrip(ballPos, radius, reachWeight, 0);
        } else {
          actor.pullHands(hand, ballPos, reachWeight, 0.38);
        }
      }
    }
    if (heldAt) {
      this.offsetBall(heldAt.sub(ballPos).multiplyScalar(leavesGrip && handover ? 1 - k : 1));
    }
    for (const { frame: p, weight } of posed) {
      if (jumpShots.has(p.move) || oneHandFinishes.has(p.move) || p.move === 'free-throw')
        this.actors[p.slot].easeShootingWrist(p.dir < 0 ? 'left' : 'right', weight);
    }
    // Let the dribble or grip settle first so either side reaches the same visible ball.
    const handler =
      ball.state === 'loose' && aBall.segment !== bBall.segment ? aBall.controller : possessionSlot;
    if (handler >= 0)
      for (const { frame: p, cursor, weight } of posed) {
        if (p.move !== 'steal-reach' || p.slot < 5 === handler < 5) continue;
        const into = smooth((cursor - stealWindow.from) / (stealCue - stealWindow.from));
        const out = 1 - smooth((cursor - stealCue) / (stealWindow.to - stealCue));
        if (into * out <= 0) continue;
        const hand = p.dir < 0 ? 'left' : 'right';
        const actor = this.actors[p.slot];
        const gap = actor.ballSocket(hand).distanceTo(ballPos);
        actor.pullHands(hand, ballPos, weight * into * out * smooth((0.8 - gap) / 0.4), 0.65);
      }
    if (handContact && posed[handContact.by]?.frame.instance === handContact.instance) {
      const actor = this.actors[handContact.by];
      const fade = 1 - smooth((tick - handContact.at) / 5);
      actor.pullHands(handContact.hand, new THREE.Vector3(...handContact.point), fade, 0.45);
    }
  }

  shareDraws(camera: THREE.Camera, enabled: boolean) {
    if (!this.actors.length) return;
    if (!this.group.visible) {
      this.instances?.hide();
      return;
    }
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const onscreen = this.actors.filter((actor) => {
      const { root } = actor;
      const height = this.size * root.scale.y;
      this.bounds.center.copy(root.position).y += height * 0.5;
      // Pad for reaching, jumping, and the fitted root movement in dives.
      this.bounds.radius = Math.max(1.6, height * 1.05);
      actor.model.visible = root.visible && this.frustum.intersectsSphere(this.bounds);
      actor.appearanceHead.sync(actor.model.visible);
      return actor.model.visible && actor.appearanceHead.ready;
    });
    if (enabled && onscreen.length > 1) this.instances?.draw(onscreen);
    else this.instances?.hide();
  }

  override recolor(colors: string[]) {
    this.appearance.colors = [...colors];
    this.actors.forEach((actor, i) => actor.setColor(colors[i]));
    super.recolor(colors);
  }

  override setHeights(heights: number[]) {
    this.appearance.heights = [...heights];
    this.actors.forEach((actor, i) => actor.root.scale.setScalar(heights[i] / this.size));
    super.setHeights(heights);
  }

  override body(slot: number): THREE.Object3D {
    return this.actors[slot]?.root ?? super.body(slot);
  }

  dispose() {
    this.disposed = true;
    this.rigReady = false;
    this.finishes.dispose();
    this.instances?.dispose();
    this.actors.forEach((actor) => actor.dispose());
    this.heads?.dispose();
    this.labels.dispose();
  }
}
