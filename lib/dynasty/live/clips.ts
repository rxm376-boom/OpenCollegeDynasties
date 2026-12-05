// The model and animation contract: what each sport's rigged players and clips must be so the
// screen shows exactly what the live engine decides (core.ts), the choices the screen makes when
// it plays them, and the clip check that holds every clip to the engine's motion data
// (docs/LIVE_GAME.md, Players and animation).
//
// Football and basketball each have their own rig, body, clip library and binding; they share
// only this contract and the screen's player interface. The engine names moves, anchors and
// motion data and never a bone: a sport's binding is the one place its rig's node names live.
// Everything here reads a sport's MOVES and ANCHORS as they stand, so the moves can grow without
// this file changing.
//
// Frames: a clip is checked in the player's own frame, forward, up and to his right (core.ts
// Local), in the sport's unit for a player of average size. The movement root is the node under
// the player on the ground, facing forward. The engine moves the player (stick, travel, lift)
// and the screen pins the movement root to the engine's root, so every other node is read
// relative to the movement root on the same tick.
import * as DM from '../det-math';
import { TICK, type Align, type Anchor, type Blend, type Local, type MoveDef } from './core';
import { variant } from './pose-history';
import { ease, liftAt, toLocal, travelAt } from './run';
export { variant };

// ---------------------------------------------------------------------------------------------
// What the check is given

/** A sport's moves as the engine has them (football.ts, hoops.ts). */
export type SportMoves = {
  moves: Readonly<Record<string, MoveDef>>;
  anchors: Readonly<Record<string, Anchor>>;
  /** Gravity in the sport's unit a second squared: the lift between leave and land. */
  gravity: number;
  /** Metres to one of the sport's units (football yards 0.9144, basketball 1). */
  unit: number;
};

/** A rig as built: its node hierarchy and its skins. No bone count is assumed. */
export type Rig = {
  /** Every node (bones, sockets, helpers) and its parent's name, '' at the top. */
  nodes: Readonly<Record<string, string>>;
  /** Each skinned mesh: the joints its skin binds and, per vertex, four joint indices and four
   *  weights (glTF JOINTS_0 and WEIGHTS_0). */
  skins: {
    mesh: string;
    joints: readonly string[];
    indices: ArrayLike<number>;
    weights: ArrayLike<number>;
  }[];
};

/**
 * One clip, sampled as the screen plays it (three.js AnimationMixer with the action's time set,
 * evaluated with no added time). Ticks may be fractional.
 */
export type Clip = {
  /** Length in ticks at rate 1: seconds times 60. */
  ticks: number;
  /** The nodes it has tracks for. */
  targets: readonly string[];
  /** The movement root at a tick, in the frame the root had on the clip's first tick. */
  root(tick: number): { at: Local; facing: number };
  /** A node's point at a tick, relative to the movement root on that tick. */
  at(node: string, tick: number): Local;
};

/** A sport's built clips and the rig they play on. */
export type Library = { rig: Rig; clips: Readonly<Record<string, Clip>> };

/** The clips for one move. Variants share the move's timing, reach and travel. */
export type MoveClips = {
  /** Variants for the move; for a sided move, its right side (dir 1). */
  clips: string[];
  /** A sided move's clips authored for its left side (dir -1). Without them the right side's
   *  clips are mirrored, and every one of them must be mirror-safe. */
  left?: string[];
};

/** Where the engine's points are on one sport's rig, and which clip plays each move. */
export type Binding = {
  /** The movement root, pinned to the engine's root on screen. */
  root: string;
  pelvis: string;
  head: string;
  spine: string;
  feet: [left: string, right: string];
  hands: [left: string, right: string];
  /** The ball-centre helper for each anchor (core.ts Anchor): a socket where the ball's centre
   *  sits, such as a point between the palms for a two-hand catch or in the palm for a carry. */
  ball: Readonly<Record<string, string>>;
  /** Points that can make a move's reach, per move. Moves left out reach with the hands. */
  reach?: Readonly<Record<string, string[]>>;
  /** For every pair and every loop that engages another player (core.ts Align): the contact
   *  point on this player and on the partner, and for a loop, the partner's move. */
  contact: Readonly<Record<string, { self: string; partner: string; against?: string }>>;
  /** The body's own volumes, as capsules between two nodes with a radius in the sport's unit. */
  body: { from: string; to: string; radius: number }[];
  /** Limb ends that must stay out of the body: hands and feet. */
  limbs: string[];
  /** Each left or right node and its opposite. */
  mirror: Readonly<Record<string, string>>;
  /** Clips that may be mirrored for the other side. */
  mirrorSafe: readonly string[];
  /** Every move's clips: every key of the sport's moves, and nothing else. */
  moves: Readonly<Record<string, MoveClips>>;
  /** The upper body held over the legs' loop while the ball sits at an anchor (a carry while
   *  running). Every anchor a move ends on has one. */
  hold: Readonly<Record<string, string>>;
  /** The sport's other overlays (basketball's dribbling arm on its own clock), with where the
   *  ball's centre must be on given ticks. */
  layers?: Readonly<Record<string, { clip: string; ball?: [tick: number, anchor: string][] }>>;
  /** Moving loops blended by speed and direction instead of switched (blend spaces). */
  spaces?: Readonly<Record<string, Space>>;
  /** The chains the screen bends by inverse kinematics after the clip: each leg (hip, knee,
   *  ankle) to keep a planted foot where it planted, each arm (shoulder, elbow, wrist) to bring
   *  the hands onto the ball. */
  chains?: { legs: [left: Chain, right: Chain]; arms: [left: Chain, right: Chain] };
};

/** Three nodes bent by a two-bone solve: the root joint, the middle joint and the end. */
export type Chain = [root: string, mid: string, end: string];

/**
 * A blend space: the clips for a set of the engine's moving loops (walk, jog, run, sprint, a
 * backpedal, a shuffle), each made at a speed and a heading, mixed by the player's own speed
 * and the way he moves against the way he faces, so a player speeding up or drifting sideways
 * flows instead of stepping from clip to clip. The engine's move still sets the phase: every
 * sample plays at the same share of its cycle (`spacePhase`), so they stay in step, and each one
 * plants the same foot at the start of its cycle.
 */
export type Space = {
  /** The engine's moving loops it plays. Every speed they run at lies inside the samples'. */
  moves: string[];
  /** Each clip is a moving loop at `speed` (the sport's unit a second) heading `angle` off his
   *  facing (radians, 0 straight ahead, toward his right positive). Samples share angles in
   *  rows; a speed-0 sample, if any, belongs to every row. */
  samples: { clip: string; speed: number; angle: number }[];
};

// ---------------------------------------------------------------------------------------------
// What the screen does with a binding (the same choices the check makes)

/** The clip a player's move plays: a variant picked from his id and the move's instance, so
 *  every device and every replay shows the same one, and whether it plays mirrored. */
export function pickClip(
  b: Pick<Binding, 'moves'>,
  move: string,
  dir: -1 | 0 | 1,
  id: string,
  instance: number,
): { clip: string; mirror: boolean } | null {
  const m = b.moves[move];
  if (!m || !m.clips.length) return null;
  const left = dir < 0,
    list = left && m.left?.length ? m.left : m.clips;
  return { clip: list[variant(id, instance, list.length)], mirror: left && !m.left?.length };
}

/** The clip and place a blend's outgoing pose comes from: the variant, side and cursor the old
 *  move had when the new one began, so the pose the blend leaves is the one that was on screen. */
export function blendFrom(
  b: Pick<Binding, 'moves'>,
  defs: Readonly<Record<string, MoveDef>>,
  blend: Blend<string>,
  id: string,
) {
  const pick = pickClip(b, blend.from, blend.dir, id, blend.instance),
    def = defs[blend.from];
  return pick && def ? { ...pick, time: clipTime(def, blend.cursor) } : null;
}

/** A velocity in a player's own frame (forward, right) as a blend space reads it: the speed, and
 *  the heading off his facing (radians, toward his right positive). */
export function motionOf([forward, right]: readonly [number, number]) {
  const speed = Math.sqrt(forward * forward + right * right);
  return { speed, angle: speed > 0 ? DM.atan2(right, forward) : 0 };
}
/** A player's velocity on a frame in his own frame: forward and to his right. */
export function localVelocity(p: { vx: number; vz: number; facing: number }) {
  return toLocal(p.vx, p.vz, p.facing);
}
/** The blend space that plays a move, if one does. */
export function spaceFor(b: Pick<Binding, 'spaces'>, move: string): Space | null {
  return Object.values(b.spaces ?? {}).find((sp) => sp.moves.includes(move)) ?? null;
}
/** A blend's outgoing pose when its move plays in a blend space: the clips and weights at the
 *  velocity it left with, and the phase they play at. Null when no space plays the move. */
export function blendSpaceFrom(
  b: Pick<Binding, 'spaces'>,
  defs: Readonly<Record<string, MoveDef>>,
  blend: Blend<string>,
) {
  const space = spaceFor(b, blend.from),
    def = defs[blend.from];
  if (!space || !def) return null;
  const { speed, angle } = motionOf(blend.vel);
  return { weights: spaceWeights(space, speed, angle), phase: spacePhase(def, blend.cursor) };
}

/** How far through its cycle a moving loop is (0 to 1): the phase every sample of a blend space
 *  plays at, each at that share of its own length. */
export function spacePhase(def: MoveDef, cursor: number) {
  return clipTime(def, cursor) / def.ticks;
}

/** The space's clips and their weights for a player moving at `speed`, `angle` off his facing:
 *  between the two rows of angles either side, and in each row between the two speeds either
 *  side (held at the ends). Weights add to one. */
export function spaceWeights(space: Space, speed: number, angle: number) {
  const still = space.samples.filter((x) => x.speed === 0),
    moving = space.samples.filter((x) => x.speed > 0),
    rows = [...new Set(moving.map((x) => x.angle))].sort((a, b) => a - b),
    out = new Map<string, number>(),
    put = (clip: string, w: number) => w > 0 && out.set(clip, (out.get(clip) ?? 0) + w);
  if (!rows.length) {
    if (still[0]) put(still[0].clip, 1);
    return out;
  }
  const wrap = (a: number) => {
    const t = 2 * Math.PI;
    return (((a % t) + t + Math.PI) % t) - Math.PI;
  };
  const a = wrap(angle);
  // the rows either side, round the circle
  let lo = rows[rows.length - 1],
    hi = rows[0];
  for (let i = 0; i < rows.length; i++)
    if (rows[i] <= a && (i === rows.length - 1 || rows[i + 1] > a)) {
      lo = rows[i];
      hi = rows[(i + 1) % rows.length];
    }
  const span = wrap(hi - lo) || 2 * Math.PI,
    k = rows.length === 1 ? 0 : Math.min(1, Math.max(0, wrap(a - lo) / span));
  const row = (at: number, w: number) => {
    const line = [...still, ...moving.filter((x) => x.angle === at)].sort(
      (p, q) => p.speed - q.speed,
    );
    if (speed <= line[0].speed) return put(line[0].clip, w);
    for (let i = 1; i < line.length; i++)
      if (speed <= line[i].speed) {
        const f = (speed - line[i - 1].speed) / (line[i].speed - line[i - 1].speed);
        put(line[i - 1].clip, w * (1 - f));
        return put(line[i].clip, w * f);
      }
    put(line[line.length - 1].clip, w);
  };
  row(lo, 1 - k);
  if (k > 0) row(hi, k);
  return out;
}

/**
 * Two-bone inverse kinematics on points: where the middle and end joints go for the end to reach
 * `target`, the bones keeping their lengths and the middle joint bending toward `pole`. A target
 * out of reach is met as near as the straightened chain gets. The screen turns the points into
 * the joints' rotations.
 */
export function twoBone(root: Local, mid: Local, end: Local, target: Local, pole: Local) {
  const a = dist(root, mid),
    b = dist(mid, end),
    d0 = dist(root, target),
    d = Math.min(Math.max(d0, Math.abs(a - b) + 1e-9), a + b - 1e-9),
    dir: Local = d0 > 1e-9 ? scale(sub(target, root), 1 / d0) : [1, 0, 0];
  // along the root-to-target line, and out toward the pole
  const along = (a * a - b * b + d * d) / (2 * d),
    out = Math.sqrt(Math.max(0, a * a - along * along)),
    toPole = sub(pole, root),
    side = sub(toPole, scale(dir, dot(toPole, dir))),
    n = Math.sqrt(dot(side, side)),
    up: Local = n > 1e-9 ? scale(side, 1 / n) : perpendicular(dir);
  const m = add(add(root, scale(dir, along)), scale(up, out));
  return { mid: m, end: add(root, scale(dir, d)) };
}

/** Keeps a planted foot on the ground where it planted while its clip has it down, so a foot
 *  never skates; it lets go when the clip lifts it. One per foot per player, on the field's
 *  points. */
export class FootLock {
  private at: Local | null = null;
  /** The foot's point this frame (from the clip, placed on the field) and whether the clip has
   *  it planted; returns where the foot goes. */
  update(foot: Local, planted: boolean): Local {
    if (!planted) {
      this.at = null;
      return foot;
    }
    this.at ??= foot;
    return this.at;
  }
  reset() {
    this.at = null;
  }
}

/** How far the hands move to meet the ball: from the ball-centre helper to the ball, unless the
 *  gap is more than `most` (the ball isn't in his hands, or the frames disagree), when they stay
 *  with the clip. */
export function handPull(helper: Local, ball: Local, most: number): Local {
  const gap = sub(ball, helper);
  return dot(gap, gap) <= most * most ? gap : [0, 0, 0];
}

/** A clip's time in ticks for a published cursor: a loop's phase, a once move's place. */
export function clipTime(def: MoveDef, cursor: number) {
  if (def.kind === 'loop') return ((cursor % def.ticks) + def.ticks) % def.ticks;
  return Math.min(def.ticks, Math.max(0, cursor));
}

/** How much of the new move shows in a blend at a tick (fractional between frames): the same
 *  smoothstep the ball eases by. The old move's pose is held at the blend's cursor. */
export function blendWeight(blend: Blend<string>, tick: number) {
  return ease((tick - blend.start) / Math.max(1, blend.ticks));
}

/** A clip as its mirror plays: each node takes its opposite's place, across the forward line. */
export function mirrored(c: Clip, map: Readonly<Record<string, string>>): Clip {
  const flip = ([f, u, r]: Local): Local => [f, u, -r];
  return {
    ticks: c.ticks,
    targets: c.targets.map((n) => map[n] ?? n),
    root: (t) => {
      const r = c.root(t);
      return { at: flip(r.at), facing: -r.facing };
    },
    at: (n, t) => flip(c.at(map[n] ?? n, t)),
  };
}

// ---------------------------------------------------------------------------------------------
// The clip check

/** How far off a clip may be, in metres (radians for facing). */
export const TOLERANCE = {
  /** The ball-centre helper off its anchor, or off the ball's eased path. */
  ball: 0.03,
  /** A loop's last pose off its first. */
  loop: 0.01,
  /** The movement root off the engine's root: in place for a stick move, on the lift's arc. */
  root: 0.02,
  facing: 0.02,
  /** The pelvis off the movement root across the ground (it may bob, sway and shift). */
  pelvis: 0.3,
  /** A foot this low is planted. */
  plant: 0.03,
  /** A planted foot moving against the ground in one tick. */
  slide: 0.01,
  /** The two contact points apart over a contact window. */
  contact: 0.08,
  /** How deep a limb end, or a partner's body, may press into a body. */
  sink: 0.05,
  /** The most the ball-centre helper moves in one tick of a blend. */
  step: 0.25,
};

export type Check =
  | 'coverage'
  | 'skinning'
  | 'targets'
  | 'length'
  | 'loop'
  | 'root'
  | 'travel'
  | 'lift'
  | 'pelvis'
  | 'feet'
  | 'ball'
  | 'reach'
  | 'contact'
  | 'body'
  | 'transition'
  | 'mirror'
  | 'space'
  | 'chain';

export type Failure = {
  check: Check;
  move: string;
  clip: string;
  /** 1 the right side, -1 the left (a mirrored or authored left clip). */
  side?: 1 | -1;
  tick?: number;
  /** How far off, in metres (radians for facing). */
  off?: number;
  detail: string;
};

const sub = (a: Local, b: Local): Local => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Local, b: Local): Local => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mix = (a: Local, b: Local, k: number): Local => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
const dot = (a: Local, b: Local) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Local, k: number): Local => [a[0] * k, a[1] * k, a[2] * k];
const perpendicular = (d: Local): Local => (Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
const dist = (a: Local, b: Local) => DM.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const side3 = ([f, u, r]: Local, s: 1 | -1): Local => [f, u, r * s];
/** A point in a partner's frame brought into this player's: his root at `at`, turned by `a`. */
const turn = ([f, u, r]: Local, a: number): Local => [
  f * DM.cos(a) - r * DM.sin(a),
  u,
  f * DM.sin(a) + r * DM.cos(a),
];
/** Distance from a point to a segment. */
function toSegment(p: Local, a: Local, b: Local) {
  const ab = sub(b, a),
    l = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2],
    k = l
      ? Math.max(
          0,
          Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l),
        )
      : 0;
  return dist(p, mix(a, b, k));
}

/** Integer ticks 0 to n. */
const ticksTo = (n: number) => Array.from({ length: Math.floor(n) + 1 }, (_, i) => i);

/** Where the engine has its root on a move's tick, in the move's starting frame (stick moves
 *  stay put: the stick moves the player, not the clip). */
function engineRoot(sport: SportMoves, def: MoveDef, t: number, s: 1 | -1): Local {
  const [f, r] = travelAt(def, t),
    y = def.kind === 'loop' ? 0 : liftAt(def, t, sport.gravity);
  return [f, y, r * s];
}

/** The ball's eased path through a move's keyframes (core.ts, the ball in hands), from the first
 *  keyframe on: where it must be, and the anchors either side. Before the first, null. A loop's
 *  keyframe (tick 0) is where it keeps the ball on every tick of its cycle. */
function ballPath(sport: SportMoves, def: MoveDef, t: number) {
  const keys = def.ball || [];
  if (!keys.length) return null;
  if (def.kind === 'loop') return { at: sport.anchors[keys[0][1]].at, near: [keys[0][1]] };
  if (t < keys[0][0]) return null;
  const i = keys.findIndex(([k]) => k > t);
  if (i < 0) {
    const last = keys[keys.length - 1][1];
    return { at: sport.anchors[last].at, near: [last] };
  }
  const [t0, a] = keys[i - 1],
    [t1, b] = keys[i];
  return {
    at: mix(sport.anchors[a].at, sport.anchors[b].at, ease((t - t0) / Math.max(1e-9, t1 - t0))),
    near: [a, b],
  };
}

/** Checks one sport's clip library and binding against its moves. Empty when every clip fits.
 *  `chains` are moves the engine plays one after the other (from a season of its logs), for the
 *  transition check. */
export function checkClips(
  sport: SportMoves,
  binding: Binding,
  lib: Library,
  chains: readonly [from: string, to: string][] = [],
): Failure[] {
  const out: Failure[] = [],
    m = sport.unit,
    tol = (k: keyof typeof TOLERANCE) => TOLERANCE[k] / (k === 'facing' ? 1 : m),
    fail = (f: Failure) => {
      // offs are worked in the sport's unit and reported in metres
      if (f.off !== undefined) f.off = +(f.off * m).toFixed(3);
      out.push(f);
    },
    nodes = lib.rig.nodes,
    has = (n: string) => Object.prototype.hasOwnProperty.call(nodes, n);

  // --- every name the binding uses is on the rig, and every move has its clips
  const named = [
    binding.root,
    binding.pelvis,
    binding.head,
    binding.spine,
    ...binding.feet,
    ...binding.hands,
    ...Object.values(binding.ball),
    ...Object.values(binding.reach ?? {}).flat(),
    ...Object.values(binding.contact).flatMap((c) => [c.self, c.partner]),
    ...binding.body.flatMap((c) => [c.from, c.to]),
    ...binding.limbs,
    ...Object.keys(binding.mirror),
    ...Object.values(binding.mirror),
  ];
  for (const n of new Set(named))
    if (!has(n))
      fail({ check: 'coverage', move: '', clip: '', detail: `the rig has no node ${n}` });
  for (const [a, b] of Object.entries(binding.mirror))
    if (binding.mirror[b] !== a)
      fail({
        check: 'mirror',
        move: '',
        clip: '',
        detail: `${a}'s opposite ${b} doesn't name it back`,
      });
  for (const a of Object.keys(sport.anchors))
    if (!binding.ball[a])
      fail({
        check: 'coverage',
        move: '',
        clip: '',
        detail: `no ball-centre helper for anchor ${a}`,
      });

  const used = new Set<string>();
  const clipOf = (move: string, name: string) => {
    used.add(name);
    const c = lib.clips[name];
    if (!c) fail({ check: 'coverage', move, clip: name, detail: 'no such clip in the library' });
    return c;
  };
  for (const move of Object.keys(binding.moves))
    if (!sport.moves[move])
      fail({ check: 'coverage', move, clip: '', detail: 'the engine has no such move' });

  // the clips for each move, side by side: [name, clip, side]
  const sides = new Map<string, [string, Clip, 1 | -1][]>();
  for (const [move, def] of Object.entries(sport.moves)) {
    const mc = binding.moves[move],
      list: [string, Clip, 1 | -1][] = [];
    sides.set(move, list);
    if (!mc?.clips.length) {
      fail({ check: 'coverage', move, clip: '', detail: 'no clip plays this move' });
      continue;
    }
    for (const name of mc.clips) {
      const c = clipOf(move, name);
      if (c) list.push([name, c, 1]);
    }
    if (!def.sided) {
      if (mc.left?.length)
        fail({ check: 'coverage', move, clip: '', detail: 'left clips for a move with no side' });
      continue;
    }
    if (mc.left?.length) {
      for (const name of mc.left) {
        const c = clipOf(move, name);
        if (c) list.push([name, c, -1]);
      }
      continue;
    }
    for (const name of mc.clips) {
      const c = lib.clips[name];
      if (!c) continue;
      if (!binding.mirrorSafe.includes(name))
        fail({
          check: 'mirror',
          move,
          clip: name,
          detail: 'mirrored for the left side but not marked mirror-safe',
        });
      list.push([name, mirrored(c, binding.mirror), -1]);
    }
  }
  for (const c of Object.values(binding.hold)) used.add(c);
  for (const l of Object.values(binding.layers ?? {})) used.add(l.clip);
  for (const sp of Object.values(binding.spaces ?? {}))
    for (const x of sp.samples) used.add(x.clip);
  for (const name of Object.keys(lib.clips))
    if (!used.has(name))
      fail({
        check: 'coverage',
        move: '',
        clip: name,
        detail: 'no move, hold or layer plays this clip',
      });

  // --- skinning, against whatever rig the sport supplies
  for (const s of lib.rig.skins) {
    for (const j of s.joints)
      if (!has(j))
        fail({
          check: 'skinning',
          move: '',
          clip: s.mesh,
          detail: `skin joint ${j} is not on the rig`,
        });
    const n = Math.floor(s.weights.length / 4);
    let bad = 0,
      first = -1;
    for (let v = 0; v < n; v++) {
      let sum = 0,
        wrong = false;
      for (let k = 0; k < 4; k++) {
        const w = s.weights[v * 4 + k];
        sum += w;
        if (w > 0 && !(s.indices[v * 4 + k] < s.joints.length)) wrong = true;
      }
      if (wrong || Math.abs(sum - 1) > 0.01) {
        bad++;
        if (first < 0) first = v;
      }
    }
    if (bad)
      fail({
        check: 'skinning',
        move: '',
        clip: s.mesh,
        detail: `${bad} vertices unweighted, weighted to no joint or not summing to one (first ${first})`,
      });
  }

  // --- each clip on its own
  const body = (c: Clip, t: number) =>
    binding.body.map((b) => [c.at(b.from, t), c.at(b.to, t), b.radius] as [Local, Local, number]);
  for (const [move, def] of Object.entries(sport.moves))
    for (const [name, c, s] of sides.get(move) ?? []) {
      const at = (f: Omit<Failure, 'move' | 'clip' | 'side'>) =>
        fail({ move, clip: name, side: s, ...f });
      for (const t of c.targets)
        if (!has(t))
          at({ check: 'targets', detail: `a track for ${t}, which the rig doesn't have` });
      if (!c.targets.includes(binding.pelvis))
        at({ check: 'targets', detail: 'the pelvis is not animated' });
      if (Math.abs(c.ticks - def.ticks) > 1e-6) {
        at({ check: 'length', detail: `${c.ticks} ticks long, the move is ${def.ticks}` });
        continue;
      }
      const T = ticksTo(def.ticks);

      // the movement root: in place under the stick, on the travel path, on the lift's arc
      for (const t of T) {
        const r = c.root(t),
          want = engineRoot(sport, def, t, s),
          flat = DM.hypot(r.at[0] - want[0], r.at[2] - want[2]);
        if (def.root === 'stick' ? flat > tol('root') : flat > def.root.slack) {
          at({
            check: def.root === 'stick' ? 'root' : 'travel',
            tick: t,
            off: flat,
            detail:
              def.root === 'stick'
                ? 'the movement root travels in a move the stick steers'
                : 'the movement root strays from the travel path past its slack',
          });
          break;
        }
        if (Math.abs(r.at[1] - want[1]) > tol('root')) {
          at({
            check: 'lift',
            tick: t,
            off: Math.abs(r.at[1] - want[1]),
            detail: 'the movement root is off the lift between leave and land',
          });
          break;
        }
        if (Math.abs(r.facing) > tol('facing')) {
          at({
            check: 'root',
            tick: t,
            off: Math.abs(r.facing) / m,
            detail: "the movement root turns (facing is the engine's)",
          });
          break;
        }
        const p = c.at(binding.pelvis, t);
        if (DM.hypot(p[0], p[2]) > tol('pelvis')) {
          at({
            check: 'pelvis',
            tick: t,
            off: DM.hypot(p[0], p[2]),
            detail: 'the pelvis is too far off the movement root',
          });
          break;
        }
      }

      // a loop closes, and its planted feet hold the ground at the speed it was made for
      if (def.kind === 'loop') {
        const watch = [
          binding.pelvis,
          binding.head,
          binding.spine,
          ...binding.hands,
          ...binding.feet,
        ];
        const gap = Math.max(...watch.map((n) => dist(c.at(n, 0), c.at(n, def.ticks))));
        if (gap > tol('loop'))
          at({ check: 'loop', off: gap, detail: 'the last pose does not meet the first' });
        const step = (def.cycleSpeed ?? 0) * TICK;
        for (const foot of binding.feet)
          for (let t = 0; t < def.ticks; t++) {
            const a = c.at(foot, t),
              b = c.at(foot, t + 1);
            if (a[1] > tol('plant') || b[1] > tol('plant')) continue;
            const slide = DM.hypot(b[0] + step - a[0], b[2] - a[2]);
            if (slide > tol('slide')) {
              at({ check: 'feet', tick: t, off: slide, detail: `${foot} slides while planted` });
              break;
            }
          }
      }

      // the ball: on its anchor at each keyframe, on the eased path between, held after
      for (const t of T) {
        const path = ballPath(sport, def, t);
        if (!path) continue;
        const off = Math.min(
          ...path.near.map((a) => dist(c.at(binding.ball[a] ?? '', t), path.at)),
        );
        if (off > tol('ball')) {
          const key = def.ball!.find(([k]) => k === t);
          at({
            check: 'ball',
            tick: t,
            off,
            detail: key
              ? `the ${binding.ball[key[1]]} helper is off anchor ${key[1]}`
              : "the ball-centre helper leaves the ball's eased path",
          });
          break;
        }
      }

      // reach over its whole window, on the side the move goes
      (def.reach ?? []).forEach((r, i) => {
        const points = binding.reach?.[move] ?? binding.hands,
          centre = side3(r.at, s);
        for (let t = Math.ceil(r.from); t <= Math.min(def.ticks, r.to); t++) {
          const near = Math.min(...points.map((n) => dist(c.at(n, t), centre)));
          if (near > r.radius) {
            at({
              check: 'reach',
              tick: t,
              off: near - r.radius,
              detail: `out of reach ${i} inside its window`,
            });
            break;
          }
        }
      });

      // no limb end through the body
      for (const t of T) {
        const caps = body(c, t);
        let worst = 0,
          which = '';
        for (const n of binding.limbs) {
          const p = c.at(n, t);
          for (const [a, b, rad] of caps) {
            const deep = rad - toSegment(p, a, b);
            if (deep > worst) [worst, which] = [deep, n];
          }
        }
        if (worst > tol('sink')) {
          at({ check: 'body', tick: t, off: worst, detail: `${which} passes into the body` });
          break;
        }
      }
    }

  // --- blend spaces: every speed their moves run at is covered, and every sample is an in-place
  // loop that closes, plants its feet at its own speed and heading, and starts on the same foot
  for (const [name, sp] of Object.entries(binding.spaces ?? {})) {
    const what = `space ${name}`,
      no = (detail: string, clip = '', tick?: number, off?: number) =>
        fail({ check: 'space', move: what, clip, detail, tick, off });
    if (!sp.samples.length) no('no samples');
    const top = Math.max(0, ...sp.samples.map((x) => x.speed)),
      low = Math.min(...sp.samples.map((x) => x.speed));
    for (const move of sp.moves) {
      const def = sport.moves[move];
      if (!def || def.kind !== 'loop' || !def.cycleSpeed) {
        no(`${move} is not one of the engine's moving loops`);
        continue;
      }
      const [r0, r1] = def.rates;
      if (low > def.cycleSpeed * r0 + 1e-9 || top < def.cycleSpeed * r1 - 1e-9)
        no(`${move} runs from ${def.cycleSpeed * r0} to ${def.cycleSpeed * r1}, past the samples`);
    }
    let first: string | null = null;
    for (const x of sp.samples) {
      const c = lib.clips[x.clip];
      if (!c) {
        no('no such clip in the library', x.clip);
        continue;
      }
      const T = ticksTo(c.ticks),
        step = x.speed * TICK,
        dx = step * DM.cos(x.angle),
        dz = step * DM.sin(x.angle);
      for (const t of T) {
        const r = c.root(t).at,
          p = c.at(binding.pelvis, t);
        if (DM.hypot(r[0], r[2]) > tol('root')) {
          no('the movement root travels: a sample plays in place', x.clip, t, DM.hypot(r[0], r[2]));
          break;
        }
        if (DM.hypot(p[0], p[2]) > tol('pelvis')) {
          no('the pelvis is too far off the movement root', x.clip, t, DM.hypot(p[0], p[2]));
          break;
        }
      }
      const watch = [
          binding.pelvis,
          binding.head,
          binding.spine,
          ...binding.hands,
          ...binding.feet,
        ],
        gap = Math.max(...watch.map((n) => dist(c.at(n, 0), c.at(n, c.ticks))));
      if (gap > tol('loop')) no('the last pose does not meet the first', x.clip, undefined, gap);
      for (const foot of binding.feet)
        for (let t = 0; t < c.ticks; t++) {
          const a = c.at(foot, t),
            b = c.at(foot, t + 1);
          if (a[1] > tol('plant') || b[1] > tol('plant')) continue;
          const slide = DM.hypot(b[0] + dx - a[0], b[2] + dz - a[2]);
          if (slide > tol('slide')) {
            no(`${foot} slides while planted`, x.clip, t, slide);
            break;
          }
        }
      if (x.speed > 0) {
        // in step: the same foot is the one down through the first quarter of every cycle
        const [l, r] = binding.feet.map((f) => c.at(f, c.ticks / 4)[1]),
          lead = l <= r ? binding.feet[0] : binding.feet[1];
        first ??= lead;
        if (lead !== first) no(`starts its cycle on ${lead}, the others on ${first}`, x.clip);
      }
    }
  }

  // --- IK chains: on the rig, joined, and never stretched by a clip (the solve keeps lengths)
  if (binding.chains) {
    const chains = [...binding.chains.legs, ...binding.chains.arms];
    const above = (n: string, of: string) => {
      for (let p = nodes[n]; p; p = nodes[p]) if (p === of) return true;
      return false;
    };
    for (const ch of chains) {
      const [a, b, e] = ch,
        what = `chain ${ch.join(' > ')}`;
      if (!ch.every(has)) {
        fail({ check: 'chain', move: what, clip: '', detail: 'a joint is not on the rig' });
        continue;
      }
      if (!above(b, a) || !above(e, b)) {
        fail({ check: 'chain', move: what, clip: '', detail: 'the joints are not one chain' });
        continue;
      }
      const lengths = (c: Clip, t: number) => [
        dist(c.at(a, t), c.at(b, t)),
        dist(c.at(b, t), c.at(e, t)),
      ];
      for (const [move, list] of sides)
        for (const [name, c, side] of list) {
          const [la, lb] = lengths(c, 0);
          for (const t of ticksTo(c.ticks)) {
            const [ta, tb] = lengths(c, t),
              off = Math.max(Math.abs(ta - la), Math.abs(tb - lb));
            if (off > tol('loop')) {
              fail({
                check: 'chain',
                move,
                clip: name,
                side,
                tick: t,
                off,
                detail: `${what} stretches`,
              });
              break;
            }
          }
        }
    }
  }

  // --- hold poses and layers keep the ball at their anchors
  const ends = new Set<string>();
  for (const def of Object.values(sport.moves))
    if (def.ball?.length) ends.add(def.ball[def.ball.length - 1][1]);
  for (const a of ends)
    if (!binding.hold[a])
      fail({
        check: 'coverage',
        move: '',
        clip: '',
        detail: `no hold pose for anchor ${a}, which a move ends on`,
      });
  const keyed: [string, string, [number, string][]][] = [
    ...Object.entries(binding.hold).map(([a, clip]): [string, string, [number, string][]] => [
      `hold ${a}`,
      clip,
      [[-1, a]],
    ]),
    ...Object.entries(binding.layers ?? {}).map(([n, l]): [string, string, [number, string][]] => [
      n,
      l.clip,
      l.ball ?? [],
    ]),
  ];
  for (const [what, name, keys] of keyed) {
    const c = lib.clips[name];
    if (!c) {
      fail({ check: 'coverage', move: what, clip: name, detail: 'no such clip in the library' });
      continue;
    }
    for (const [k, a] of keys) {
      const anchor = sport.anchors[a];
      if (!anchor) {
        fail({ check: 'coverage', move: what, clip: name, detail: `no anchor ${a}` });
        continue;
      }
      for (const t of k < 0 ? ticksTo(c.ticks) : [k]) {
        const off = dist(c.at(binding.ball[a] ?? '', t), anchor.at);
        if (off > tol('ball')) {
          fail({
            check: 'ball',
            move: what,
            clip: name,
            tick: t,
            off,
            detail: `the ball-centre helper is off anchor ${a}`,
          });
          break;
        }
      }
    }
  }

  // --- pairs and engagements: placed at their alignment, the contact points meet over the
  // whole contact window and the bodies don't pass through each other before it
  const done = new Set<string>();
  for (const [move, def] of Object.entries(sport.moves)) {
    if (!def.align) continue;
    const contact = binding.contact[move];
    if (!contact) {
      fail({
        check: 'coverage',
        move,
        clip: '',
        detail: 'no contact points for a move that engages a partner',
      });
      continue;
    }
    const other = def.kind === 'pair' ? def.partner! : contact.against;
    if (!other || !sport.moves[other]) {
      fail({
        check: 'coverage',
        move,
        clip: '',
        detail: 'an engaging loop names no partner move it plays against',
      });
      continue;
    }
    const key = [move, other].sort().join('|');
    if (done.has(key) && def.kind === 'pair') continue;
    done.add(key);
    const odef = sport.moves[other];
    checkPair(sport, binding, def, move, odef, other, contact, sides, def.align, tol, fail);
  }

  // --- transitions the engine plays, over each move's blend, and the exits a broken contact takes
  const all: [string, string, number | null][] = chains.map(([a, b]) => [a, b, null]);
  for (const [move, def] of Object.entries(sport.moves))
    if (def.align?.broken && def.markers?.contact !== undefined)
      all.push([move, def.align.broken[0], def.markers.contact]);
  for (const [from, to, at0] of all) {
    const fd = sport.moves[from],
      td = sport.moves[to];
    if (!fd || !td) {
      fail({
        check: 'transition',
        move: `${from} > ${to}`,
        clip: '',
        detail: 'a chain names a move the engine has not got',
      });
      continue;
    }
    const starts =
      at0 !== null ? [at0] : fd.kind === 'loop' ? [0, Math.floor(fd.ticks / 2)] : [fd.ticks];
    for (const [fn, fc] of (sides.get(from) ?? []).filter(([, , s]) => s === 1))
      for (const [tn, tc] of (sides.get(to) ?? []).filter(([, , s]) => s === 1))
        for (const cur of starts)
          transition(binding, fc, cur, tc, td, `${from} > ${to}`, `${fn} > ${tn}`, tol, fail);
  }
  return out;
}

function checkPair(
  sport: SportMoves,
  binding: Binding,
  def: MoveDef,
  move: string,
  odef: MoveDef,
  other: string,
  contact: { self: string; partner: string },
  sides: Map<string, [string, Clip, 1 | -1][]>,
  align: Align,
  tol: (k: keyof typeof TOLERANCE) => number,
  fail: (f: Failure) => void,
) {
  const mine = sides.get(move) ?? [],
    theirs = sides.get(other) ?? [];
  const from = def.markers?.contact ?? (def.kind === 'loop' ? 0 : null);
  for (const [an, ac, s] of mine) {
    const os: 1 | -1 = odef.sided ? s : 1,
      offset = side3(align.offset, s),
      facing = align.facing * s;
    for (const [bn, bc, bs] of theirs) {
      if (bs !== os) continue;
      if (Math.abs(ac.ticks - def.ticks) > 1e-6 || Math.abs(bc.ticks - odef.ticks) > 1e-6) continue;
      const clip = `${an} with ${bn}`,
        // both players' points in this player's frame, from the engine's roots
        here = (n: string, t: number) => add(engineRoot(sport, def, t, s), ac.at(n, t)),
        ot = (t: number) => (odef.kind === 'loop' ? t % odef.ticks : t),
        there = (n: string, t: number) =>
          add(offset, turn(add(engineRoot(sport, odef, ot(t), os), bc.at(n, ot(t))), facing));
      if (from !== null)
        for (let t = from; t <= def.ticks; t++) {
          const off = dist(here(contact.self, t), there(contact.partner, t));
          if (off > tol('contact')) {
            fail({
              check: 'contact',
              move,
              clip,
              side: s,
              tick: t,
              off,
              detail: `${contact.self} and the partner's ${contact.partner} come apart inside the contact window`,
            });
            break;
          }
        }
      const end = from ?? def.ticks;
      for (let t = 0; t < end; t++) {
        let worst = 0;
        for (const p of binding.body)
          for (const q of binding.body) {
            const a0 = here(p.from, t),
              a1 = here(p.to, t),
              b0 = there(q.from, t),
              b1 = there(q.to, t);
            // closest approach of the two capsules' axes, sampled along each
            let near = Infinity;
            for (let i = 0; i <= 4; i++) {
              near = Math.min(
                near,
                toSegment(mix(a0, a1, i / 4), b0, b1),
                toSegment(mix(b0, b1, i / 4), a0, a1),
              );
            }
            worst = Math.max(worst, p.radius + q.radius - near);
          }
        if (worst > tol('sink')) {
          fail({
            check: 'contact',
            move,
            clip,
            side: s,
            tick: t,
            off: worst,
            detail: 'the two bodies pass through each other before contact',
          });
          break;
        }
      }
    }
  }
}

function transition(
  binding: Binding,
  fc: Clip,
  cur: number,
  tc: Clip,
  td: MoveDef,
  move: string,
  clip: string,
  tol: (k: keyof typeof TOLERANCE) => number,
  fail: (f: Failure) => void,
) {
  const n = Math.max(1, td.blendIn),
    first = td.ball?.[0]?.[1],
    helper = first ? binding.ball[first] : null,
    pose = (node: string, t: number) => mix(fc.at(node, cur), tc.at(node, t), ease(t / n));
  let last: Local | null = null;
  for (let t = 0; t <= n; t++) {
    if (helper) {
      const p = pose(helper, t);
      if (last && dist(p, last) > tol('step')) {
        fail({
          check: 'transition',
          move,
          clip,
          tick: t,
          off: dist(p, last),
          detail: 'the ball-centre helper jumps in the blend',
        });
        return;
      }
      last = p;
    }
    for (const l of binding.limbs) {
      const p = pose(l, t);
      for (const b of binding.body) {
        const deep = b.radius - toSegment(p, pose(b.from, t), pose(b.to, t));
        if (deep > tol('sink')) {
          fail({
            check: 'transition',
            move,
            clip,
            tick: t,
            off: deep,
            detail: `${l} passes into the body in the blend`,
          });
          return;
        }
      }
    }
  }
}
