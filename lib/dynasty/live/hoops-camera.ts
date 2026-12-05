// Basketball's gameplay camera director (docs/LIVE_GAME.md, Controls and camera): the four
// cameras a person picks from, their settings, the framing modes that change what a camera
// frames from moment to moment, and the flip on a change of possession. It
// reads engine frames and never changes the game. Court terms: x along the length, z across
// with the near sideline (the camera's side) at +z, y up, in meters.
import * as H from './hoops';
import {
  DeadZone,
  Spring1,
  Spring3,
  Zoom,
  fovToFit,
  lerp3,
  punch,
  wrap,
  yawOf,
  type Pose,
  type V3,
} from './view-camera';

export const CAMERAS = ['game', 'close', 'broadcast', 'sideline'] as const;
export type CameraId = (typeof CAMERAS)[number];
export const CAMERA_NAMES: Record<CameraId, string> = {
  game: 'Game',
  close: 'Close',
  broadcast: 'Broadcast',
  sideline: 'Low Sideline',
};

export function isSidelineCamera(camera: CameraId) {
  return RIGS[camera].kind === 'sideline';
}

/** A person's camera settings: every camera has the same ones. Zoom and Height are steps 0–4. */
export type CameraSettings = {
  camera: CameraId;
  zoom: number;
  height: number;
  autoFlip: boolean;
  flipStyle: 'spin' | 'cut';
  keyZoom: boolean;
  fixedHeight: boolean;
  reverse: boolean;
};
export function defaultSettings(camera: CameraId = 'game'): CameraSettings {
  return {
    camera,
    zoom: 2,
    height: 2,
    autoFlip: !isSidelineCamera(camera),
    flipStyle: 'spin',
    keyZoom: true,
    fixedHeight: true,
    reverse: false,
  };
}
/** A stored settings value made safe: anything missing or out of range takes the default. */
export function readSettings(v: unknown): CameraSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Omit<CameraSettings, 'camera'>> & {
    camera?: unknown;
  };
  const camera =
      CAMERAS.find((id) => id === o.camera) ?? (o.camera === 'high' ? 'broadcast' : 'game'),
    d = defaultSettings(camera),
    step = (x: unknown, def: number) =>
      typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 4 ? x : def,
    flag = (x: unknown, def: boolean) => (typeof x === 'boolean' ? x : def);
  return {
    camera,
    zoom: step(o.zoom, d.zoom),
    height: step(o.height, d.height),
    autoFlip: flag(o.autoFlip, d.autoFlip),
    flipStyle: o.flipStyle === 'cut' ? 'cut' : 'spin',
    keyZoom: flag(o.keyZoom, d.keyZoom),
    fixedHeight: flag(o.fixedHeight, d.fixedHeight),
    reverse: flag(o.reverse, d.reverse),
  };
}

/** Each camera: where it sits against the focus, its height and its field of view range. */
type Rig = {
  /** Behind the team with the ball (flips), or on the sideline (slides). */
  kind: 'behind' | 'sideline';
  back: number;
  side: number;
  height: number;
  fov: [number, number];
  /** Sideline cameras: the share of the focus's travel along the sideline they slide. */
  slide?: number;
};
const RIGS: Record<CameraId, Rig> = {
  game: { kind: 'behind', back: 11, side: 6, height: 8, fov: [38, 46] },
  close: { kind: 'behind', back: 6, side: 3, height: 4.5, fov: [30, 38] },
  broadcast: {
    kind: 'sideline',
    back: 0,
    side: H.COURT.h / 2 + 9.4,
    height: 9,
    fov: [30, 42],
    slide: 0.88,
  },
  sideline: {
    kind: 'sideline',
    back: 0,
    side: H.COURT.h / 2 + 6.7,
    height: 4.65,
    fov: [34, 48],
    slide: 0.96,
  },
};

export type Framing =
  | 'inbound'
  | 'transition'
  | 'half-court'
  | 'post'
  | 'on-ball'
  | 'help'
  | 'pass'
  | 'shot'
  | 'rebound'
  | 'loose';
/** A still setup can settle. When the ball travels, the look gets there ahead of the rig. */
const TIMING: Record<Framing, { lead: number; look: number; rig: number; dead: number }> = {
  inbound: { lead: 0, look: 0.23, rig: 0.26, dead: 0.34 },
  transition: { lead: 0.4, look: 0.13, rig: 0.15, dead: 0.38 },
  'half-court': { lead: 0.3, look: 0.17, rig: 0.25, dead: 0.56 },
  post: { lead: 0.2, look: 0.19, rig: 0.23, dead: 0.48 },
  'on-ball': { lead: 0.2, look: 0.16, rig: 0.24, dead: 0.48 },
  help: { lead: 0.25, look: 0.19, rig: 0.24, dead: 0.5 },
  pass: { lead: 0.22, look: 0.075, rig: 0.18, dead: 0.2 },
  shot: { lead: 0, look: 0.11, rig: 0.23, dead: 0.24 },
  rebound: { lead: 0.2, look: 0.11, rig: 0.2, dead: 0.22 },
  loose: { lead: 0.22, look: 0.1, rig: 0.17, dead: 0.2 },
};

/** What the director reads each frame. */
export type CameraView = {
  frame: H.HoopsFrame;
  /** The person's player, or -1 for nobody (a game with no one at the controls). */
  me: number;
  /** The person's school, or ''. */
  team: string;
  /** Width over height of the picture. */
  aspect: number;
};

const v = (x: number, y: number, z: number): V3 => [x, y, z];
const pt = (p: { x: number; y?: number; z: number }, y = 1.2): V3 => [p.x, (p.y ?? 0) + y, p.z];
/** Seconds the zoom takes to widen to what has to stay on screen (view-camera.ts Zoom). */
const CATCH_UP = 0.1;
/** Max rig and aim travel, in metres per second, during automatic reframing. */
const RIG_SPEED = 27;
const AIM_SPEED = 34;
const flat = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const playable = (p: V3): V3 => [
  clamp(p[0], -H.COURT.w / 2 - 1, H.COURT.w / 2 + 1),
  p[1],
  clamp(p[2], -H.COURT.h / 2 - 1, H.COURT.h / 2 + 1),
];
const activeShot = (f: H.HoopsFrame) => {
  const a = f.action;
  if (a?.kind === 'shot' && a.phase !== 'recover') return f.players[a.by];
  return f.ball.state === 'shot' ? f.players[f.shooter] : undefined;
};
const ballProjection = (b: H.HoopsBallFrame, t: number): V3 => [
  b.x + b.vx * t,
  Math.max(0.18, b.y + b.vy * t - H.GRAVITY * t * t * 0.5),
  b.z + b.vz * t,
];

function passSubjects(f: H.HoopsFrame, ball: V3, lead: number) {
  const { ball: b, action } = f;
  if (action?.kind === 'catch' && f.players[action.by]) {
    const actor = pt(f.players[action.by]);
    return { aim: lerp3(ball, actor, 0.65), keep: [ball, actor], target: actor };
  }
  const pass = action?.kind === 'pass' ? action : undefined;
  const passer = pass && f.players[pass.by];
  const receiver = pass && f.players[pass.to];
  const origin = pass?.source ? ([...pass.source] as V3) : passer ? pt(passer) : ball;
  const inFlight = b.state === 'pass';
  const projected = playable(ballProjection(b, lead));
  const destination: V3 =
    inFlight && b.landX !== undefined && b.landZ !== undefined
      ? [b.landX, pass?.target?.[1] ?? 1.35, b.landZ]
      : pass?.target
        ? [...pass.target]
        : receiver
          ? pt(receiver, 1.25)
          : projected;
  const length = flat(origin, destination);
  let progress = 0;
  if (inFlight) {
    if (pass?.phase === 'flight' && pass.arrive !== undefined && pass.arrive > pass.at)
      progress = clamp((f.tick - pass.at) / (pass.arrive - pass.at), 0, 1);
    else if (length > 0.5) progress = clamp(1 - flat(ball, destination) / length, 0, 1);
  }
  const aim = lerp3(ball, playable(destination), inFlight ? 0.3 + 0.22 * progress : 0.25);
  aim[1] = clamp(0.85 + 0.35 * Math.max(ball[1], destination[1]), 1.25, 2.8);
  // The player's body is useful before he catches. The lens doesn't need the place he left
  // behind once a long throw is already in the air.
  const keep = [ball, destination];
  if (receiver) keep.push(pt(receiver));
  if (!inFlight) keep.push(passer ? pt(passer) : origin);
  return { aim, keep, target: playable(destination) };
}

export class HoopsCamera {
  settings: CameraSettings;
  framing: Framing = 'half-court';
  private pos = new Spring3([0, 8, 18]);
  private look = new Spring3([0, 0, 0]);
  private zoom = new Zoom(42);
  private coverage = new Spring1(0);
  private height = new Spring1(0);
  private focus = new DeadZone(0.5);
  /** Which way along x the camera looks for a behind camera: +1 or -1. */
  private dir: 1 | -1 = 1;
  /** A spin under way: when it started and where the camera was against its aim. */
  private flip: {
    t: number;
    ang: number;
    r: number;
    y: number;
    way?: 1 | -1;
    to?: number;
    toR?: number;
  } | null = null;
  private hit = -1;
  private lastTick = -Infinity;
  private started = false;
  /** Seconds since the camera started, for timing its beats. */
  private t = 0;

  constructor(settings: CameraSettings = defaultSettings()) {
    this.settings = settings;
  }

  /** A dunk or a block in live play: a 2% push in that settles, never a cut. */
  impact() {
    this.hit = this.t;
  }
  /** Settings changed: the camera goes straight to its new place. */
  set(settings: CameraSettings) {
    this.settings = settings;
    this.cut();
  }
  /** The next frame starts fresh (after a cut back from a crew shot or a new stretch). */
  cut() {
    this.started = false;
    this.flip = null;
    this.focus.reset();
    this.hit = -Infinity;
  }

  /** The framing the play calls for now. */
  framingOf(view: CameraView): Framing {
    const f = view.frame,
      b = f.ball,
      me = view.me >= 0 ? f.players[view.me] : null;
    if (b.state === 'rim') return 'rebound';
    if (b.state === 'loose') {
      const side = f.attack[f.shooting || f.possession];
      const underRim = side && Math.hypot(b.x - side * H.HOOP_X, b.z) < 4;
      return underRim ? 'rebound' : 'loose';
    }
    if (activeShot(f)) return 'shot';
    const pass = f.action;
    if (
      b.state === 'pass' ||
      pass?.kind === 'catch' ||
      (pass?.kind === 'pass' && pass.phase === 'windup')
    )
      return 'pass';
    if (f.inbound && f.phase === 'set') return 'inbound';
    const team = f.possession,
      a = team ? f.attack[team] : 0;
    if (team && f.phase === 'live') {
      const front = f.players.filter((p) => p.x * a > 0).length;
      if (front < 8) return 'transition';
    }
    const holder = b.controller >= 0 ? f.players[b.controller] : null;
    if (me && team && view.team && view.team !== team && holder && f.phase === 'live')
      return Math.hypot(me.x - holder.x, me.z - holder.z) < 2.5 ? 'on-ball' : 'help';
    if (me && holder?.slot === me.slot && me.move === 'post-up') return 'post';
    return 'half-court';
  }

  /** The camera for this frame, dt seconds after the last. */
  update(view: CameraView, dt: number): Pose {
    dt = clamp(dt, 0, 0.1);
    this.t += dt;
    const st = this.settings,
      rig = RIGS[st.camera],
      f = view.frame,
      b = f.ball,
      ball = pt(b, 0),
      me = view.me >= 0 ? f.players[view.me] : null;
    if (f.tick < this.lastTick) this.cut();
    this.lastTick = f.tick;
    // which end the camera looks toward: the rim the team playing the ball attacks (the team in
    // control through its passes, the shooting team while its try is up), held while nobody's
    const ours = view.team || Object.keys(f.attack)[0],
      play = f.control || f.shooting,
      want: 1 | -1 = st.autoFlip ? (play ? f.attack[play] : this.dir) : f.attack[ours];
    if (want !== this.dir) {
      // a sideline camera doesn't care which way the play goes
      if (rig.kind !== 'sideline') {
        if (this.started && st.flipStyle === 'spin') {
          const at = this.pos.x,
            on = this.look.x;
          this.flip = {
            t: this.t,
            ang: Math.atan2(at[2] - on[2], at[0] - on[0]),
            r: flat(at, on),
            y: at[1],
          };
        } else this.started = false;
      }
      this.dir = want;
    }
    const framing = (this.framing = this.framingOf(view));
    const timing = TIMING[framing];
    const a = this.dir,
      playDir = f.attack[play || f.possession] ?? a,
      rim = v(playDir * H.HOOP_X, H.RIM_HEIGHT, 0),
      lead = timing.lead,
      holder = b.controller >= 0 ? f.players[b.controller] : null,
      floor = holder ? pt(holder, 1.15) : ball;
    let aim: V3, keep: V3[];
    const required: V3[] = [ball];
    // the play leads by the man with the ball's own speed, not the dribble's bounces
    const lead0 = holder ?? b,
      ahead = (p: V3, s: number, by: { vx: number; vz: number } = lead0): V3 => [
        p[0] + by.vx * s,
        p[1],
        p[2] + by.vz * s,
      ];
    switch (framing) {
      case 'inbound': {
        const inb = f.players[f.inbound!.by];
        const spot = inb ? pt(inb) : ball;
        const selected =
          inb && me && me.slot !== inb.slot && me.slot < 5 === inb.slot < 5 ? pt(me) : null;
        const open = playable([spot[0] + playDir * 5, 1.1, spot[2] * 0.42]);
        aim = selected ? lerp3(spot, selected, 0.45) : lerp3(spot, open, 0.83);
        keep = [spot, ...f.players.filter((p) => flat(spot, pt(p)) < 12).map((p) => pt(p))];
        if (selected) keep.push(selected);
        required.push(spot);
        const official = f.officials?.[f.inbound!.official?.slot ?? -1];
        if (official) {
          required.push(pt(official, 0.1), pt(official, 1.85));
          keep.push(pt(official, 1.15));
        }
        break;
      }
      case 'transition':
        aim = ahead(lerp3(floor, rim, Math.min(0.28, 4 / Math.max(1, flat(floor, rim)))), lead);
        keep = [
          ball,
          ...(flat(ball, rim) < 15 ? [rim] : []),
          ...f.players
            .filter((p) => (p.x - b.x) * playDir > 0 && Math.hypot(p.x - b.x, p.z - b.z) < 10)
            .map((p) => pt(p)),
        ];
        break;
      case 'post': {
        const post = pt(holder ?? me!),
          foe = nearest(f, holder ?? me!, true),
          mate = nearest(f, holder ?? me!, false);
        aim = ahead(post, lead, holder ?? me!);
        keep = [post, rim, ...(foe ? [pt(foe)] : []), ...(mate ? [pt(mate)] : [])];
        break;
      }
      case 'on-ball': {
        const h = holder!,
          mid = lerp3(pt(me!), pt(h), 0.5),
          l = flat(mid, rim) || 1;
        aim = ahead(
          [mid[0] + ((rim[0] - mid[0]) / l) * 1, mid[1], mid[2] + ((rim[2] - mid[2]) / l) * 1],
          lead,
          h,
        );
        keep = [pt(me!), pt(h), rim];
        break;
      }
      case 'help': {
        const man = nearest(f, me!, true);
        aim = ahead(lerp3(floor, pt(me!), 0.5), lead, holder ?? b);
        keep = [ball, pt(me!), ...(man ? [pt(man)] : [])];
        break;
      }
      case 'pass': {
        const pass = passSubjects(f, ball, lead);
        aim = pass.aim;
        keep = pass.keep;
        required.push(pass.target);
        break;
      }
      case 'shot': {
        const shooter = activeShot(f)!;
        const length = flat(pt(shooter), rim);
        const mid = lerp3(pt(shooter), rim, length > 4 ? 0.55 : 0.68);
        const rising = b.state === 'shot' ? clamp(b.vy / H.GRAVITY, 0, 0.36) : 0;
        const path: V3 =
          b.state === 'shot'
            ? ballProjection(b, rising)
            : [mid[0], Math.min(4.8, H.RIM_HEIGHT + 0.15 * length), mid[2]];
        aim = lerp3(mid, path, 0.22);
        aim[1] = clamp(1.35 + 0.31 * Math.max(ball[1], path[1]), 1.8, 3.5);
        keep = [
          pt(shooter),
          ball,
          rim,
          path,
          ...[...f.players]
            .sort((p, q) => dist2(p, rim) - dist2(q, rim))
            .slice(0, 4)
            .map((p) => pt(p)),
        ];
        required.push(rim, pt(shooter, 0.15), pt(shooter, 1.85), path);
        break;
      }
      case 'rebound':
      case 'loose': {
        const near = [...f.players]
          .sort((p, q) => dist2(p, ball) - dist2(q, ball))
          .slice(0, framing === 'rebound' ? 5 : 3)
          .map((p) => pt(p));
        const travel = playable(ballProjection(b, lead));
        aim = framing === 'rebound' ? lerp3(travel, rim, 0.2) : travel;
        aim[1] = clamp(0.95 + 0.23 * ball[1], 1.05, 2.4);
        keep = [ball, travel, ...near, ...(flat(ball, rim) < 6 ? [rim] : [])];
        if (near[0]) required.push(near[0]);
        break;
      }
      default:
        aim = ahead(lerp3(floor, rim, 0.4), lead);
        keep = [rim, ...f.players.filter((p) => (p.x - b.x) * playDir > -6).map((p) => pt(p))];
    }
    const flying =
      framing === 'shot' || framing === 'pass' || framing === 'rebound' || framing === 'loose';
    const sideline = rig.kind === 'sideline',
      side = st.reverse ? -1 : 1;
    if (sideline && !flying && framing !== 'inbound') {
      if (framing !== 'transition') {
        // Keep one sideline composition as the matchup changes between a drive, post and
        // help. Track the ball handler's body to keep a static dribble from panning the court.
        aim = ahead(lerp3(floor, rim, 0.33), 0.22);
      }
      aim[2] *= 0.5;
    }
    if (
      sideline &&
      view.aspect >= 1.45 &&
      f.phase === 'live' &&
      !flying &&
      holder &&
      b.x * playDir > 0
    ) {
      // Keep both the basket and the near-side passing outlet on screen in a set offense.
      // Across a narrow display the player and ball retain priority.
      let outlet: H.HoopsPlayerFrame | undefined;
      for (const p of f.players) {
        if (
          p.slot < 5 !== holder.slot < 5 ||
          p.slot === holder.slot ||
          p.x * playDir < H.HOOP_X - 5.5 ||
          p.z * side < H.COURT.h * 0.24
        )
          continue;
        if (!outlet || p.z * side > outlet.z * side) outlet = p;
      }
      required.push(rim);
      if (outlet) required.push(pt(outlet, 0.15), pt(outlet, 1.8));
    }
    aim = this.focus.of(playable([aim[0], flying ? aim[1] : 1.15, aim[2]]), timing.dead);

    // where the rig puts the camera against that aim
    const hk = 1 + 0.12 * (st.height - 2);
    let y = rig.height * hk;
    if (!st.fixedHeight) y += Math.max(0, b.y - 3.2) * 0.6;
    // A fresh angle starts at its designed height. Starting from floor level would require
    // a fish-eye lens on the first frame, with a long zoom back in after the camera rises.
    if (!this.started) this.height.snap(y);
    else y = this.height.to(y, 0.35, dt);
    // a behind camera sits back from the ball (or the aim, or the person's man, whichever is
    // furthest back), so nothing it has to show is ever behind it
    const backmost = required.reduce((x, q) => Math.min(x, q[0] * a), aim[0] * a);
    const rear = Math.min(backmost, me ? me.x * a : Infinity) * a;
    let pos: V3;
    if (sideline) {
      pos = v(aim[0] * rig.slide!, y, side * rig.side);
    } else pos = v(rear - a * rig.back, y, aim[2] * 0.25 + side * rig.side);
    // a rig that can't hold the person's player and the ball inside its widest view (a ball
    // knocked into the far corner's seats while he guards the other corner) backs off along its
    // line until it can, instead of widening into a fish-eye
    if (!sideline) {
      const hold = (q: V3) =>
        Math.max(
          me ? fovToFit(q, aim, [pt(me)], 0.85, view.aspect) : 0,
          fovToFit(q, aim, required, 0.78, view.aspect),
        );
      for (let k = 0; k < 40 && hold(pos) > rig.fov[1]; k++)
        pos = v(pos[0] - a * 0.5, pos[1], pos[2]);
    }

    // Get above the baseline seats when an inbound pushes the rear camera off the court.
    if (!sideline) {
      const end = H.COURT.w / 2;
      pos[0] = Math.max(-end - 6, Math.min(end + 6, pos[0]));
      pos[1] = Math.max(pos[1], 3.5 + 1.4 * Math.max(0, Math.abs(pos[0]) - end));
    }
    if (!this.started) {
      this.pos.snap(pos);
      this.look.snap(aim);
    }
    const l = this.look.to(aim, timing.look, dt, AIM_SPEED);
    let p: V3;
    const fl = this.flip;
    if (fl && this.t - fl.t >= 0.6) this.flip = null;
    if (this.flip && fl) {
      // the spin: from where the camera is, it orbits the (smoothed) aim over the near side to
      // its place at the other end, rising on the way
      const k = (this.t - fl.t) / 0.6,
        e = k * k * (3 - 2 * k),
        // where it is going, smoothed so a pass that moves the rig never jerks the orbit
        g = 1 - Math.exp(-dt / 0.1),
        rawAng = Math.atan2(pos[2] - aim[2], pos[0] - aim[0]);
      fl.to = fl.to === undefined ? rawAng : fl.to + wrap(rawAng - fl.to) * g;
      fl.toR = fl.toR === undefined ? flat(pos, aim) : fl.toR + (flat(pos, aim) - fl.toR) * g;
      const toAng = fl.to,
        toR = fl.toR;
      let d = wrap(toAng - fl.ang);
      // the way round is picked once, over the near side, so it never swaps mid-spin
      if (!fl.way) {
        if (Math.sin(fl.ang + d / 2) * side < 0) d -= Math.sign(d || 1) * 2 * Math.PI;
        fl.way = d < 0 ? -1 : 1;
      } else if (Math.sign(d) !== fl.way) d += fl.way * 2 * Math.PI;
      const ang = fl.ang + d * e,
        r = fl.r + (toR - fl.r) * e;
      p = v(
        l[0] + Math.cos(ang) * r,
        fl.y + (pos[1] - fl.y) * e + 4 * Math.sin(Math.PI * e),
        l[2] + Math.sin(ang) * r,
      );
      this.pos.snap(p);
    } else p = [...this.pos.to(pos, timing.rig, dt, RIG_SPEED)];

    // the field of view that keeps the play in frame from where the camera really is, inside
    // the camera's range
    const zk = 1 - 0.08 * (st.zoom - 2),
      [lo, hi] = rig.fov;
    let fov = Math.max(lo, Math.min(hi, fovToFit(p, l, keep, 0.9, view.aspect)));
    if (framing === 'on-ball' && !sideline) fov *= 0.88;
    if (st.keyZoom && inPaint(b)) fov /= sideline ? 1.07 : 1.15;
    fov *= zk;
    // the person's player inside the middle 85% and the ball inside 70%, whatever the range,
    // the zoom setting or the key zoom say: where they are and where they will be by the time
    // the zoom has caught up to them (`Zoom`), so one going fast never gets out ahead of it
    const soon = (q: { x: number; y?: number; z: number; vx: number; vz: number }, y?: number) => [
        pt(q, y),
        pt({ x: q.x + q.vx * CATCH_UP, y: q.y, z: q.z + q.vz * CATCH_UP }, y),
      ],
      must = Math.max(
        me ? fovToFit(p, l, soon(me), 0.85, view.aspect) : 0,
        fovToFit(p, l, [...required, ballProjection(b, CATCH_UP)], 0.81, view.aspect),
      );
    if (!this.started) {
      this.zoom.snap(fov);
      this.coverage.snap(must);
      this.started = true;
    }
    // Required coverage is separate from the working lens, so a long pass or a chase
    // opens the picture immediately and settles back without a long, visible zoom.
    if (must > this.coverage.x) this.coverage.snap(must);
    const coverage = Math.max(must, this.coverage.to(must, 0.2, dt));
    const zoom = this.zoom.to(fov, dt);
    const z = Math.max(coverage, zoom * (1 - punch(this.t - this.hit)));
    return { pos: [...p], look: [...l], fov: z };
  }

  /** The heading the controls turn the stick by. */
  yaw(pose: Pose) {
    return yawOf(pose.pos, pose.look);
  }
}

function dist2(p: { x: number; z: number }, q: V3) {
  return (p.x - q[0]) ** 2 + (p.z - q[2]) ** 2;
}
/** The nearest player to p: an opponent (foe) or a teammate. Slots 0–4 are one team. */
function nearest(f: H.HoopsFrame, p: H.HoopsPlayerFrame, foe: boolean) {
  const mine = p.slot < 5;
  let best: H.HoopsPlayerFrame | null = null,
    d = Infinity;
  for (const o of f.players) {
    if (o.slot === p.slot || (o.slot < 5 === mine) === foe) continue;
    const l = Math.hypot(o.x - p.x, o.z - p.z);
    if (l < d) {
      d = l;
      best = o;
    }
  }
  return best;
}
/** Whether the ball is in the paint: inside the lane lines and the free throw line. */
export function inPaint(b: { x: number; z: number }) {
  return Math.abs(b.z) < 2.45 && Math.abs(b.x) > H.COURT.w / 2 - H.FT_LINE;
}
