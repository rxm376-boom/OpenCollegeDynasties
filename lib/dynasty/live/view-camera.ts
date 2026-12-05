// The camera's moving parts for both sports' live screens: critically damped springs, a camera
// pose, framing a set of points inside a share of the picture, and the steady angle the controls
// turn the stick by. Each sport's director (hoops-camera.ts) decides what to frame; this file
// only knows how a camera moves. It runs on the screen, never in the engine, so plain Math is
// fine here: nothing it computes reaches a result.

export type V3 = [number, number, number];

/** A camera: where it stands, where it looks, its vertical field of view in degrees, and how a
 *  crew shot is finished (depth of field on its subject, an operator's sway). */
export type Pose = {
  pos: V3;
  look: V3;
  fov: number;
  /** Depth of field: the distance in focus. Live play never has it. */
  focus?: number;
  /** A handheld operator's sway, in degrees. */
  sway?: number;
};

const LN2 = Math.log(2);
/**
 * One axis of a critically damped spring that settles to its target with the given half-life:
 * no overshoot, no bounce (the closed form, so it is exact at any frame rate).
 */
export function spring(x: number, v: number, target: number, halfLife: number, dt: number) {
  const y = (2 * LN2) / Math.max(1e-4, halfLife),
    j0 = x - target,
    j1 = v + j0 * y,
    e = Math.exp(-y * dt);
  return [e * (j0 + j1 * dt) + target, e * (v - j1 * y * dt)] as [number, number];
}

/** A spring on a 3D point. */
export class Spring3 {
  x: V3;
  private v: V3 = [0, 0, 0];
  constructor(at: V3) {
    this.x = [...at];
  }
  to(target: V3, halfLife: number, dt: number, speed = Infinity) {
    const from = speed < Infinity ? [...this.x] : null;
    for (let i = 0; i < 3; i++)
      [this.x[i], this.v[i]] = spring(this.x[i], this.v[i], target[i], halfLife, dt);
    if (from) {
      const distance = Math.hypot(this.x[0] - from[0], this.x[1] - from[1], this.x[2] - from[2]);
      const limit = speed * dt;
      if (distance > limit) {
        const share = limit / distance;
        for (let i = 0; i < 3; i++) {
          this.x[i] = from[i] + (this.x[i] - from[i]) * share;
          this.v[i] *= share;
        }
      }
    }
    return this.x;
  }
  snap(at: V3) {
    this.x = [...at];
    this.v = [0, 0, 0];
  }
}
/** A spring on one number. */
export class Spring1 {
  private v = 0;
  constructor(public x: number) {}
  to(target: number, halfLife: number, dt: number) {
    [this.x, this.v] = spring(this.x, this.v, target, halfLife, dt);
    return this.x;
  }
  snap(at: number) {
    this.x = at;
    this.v = 0;
  }
}

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const lerp3 = (a: V3, b: V3, k: number): V3 => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const DEG = Math.PI / 180;

/** The camera's own axes: forward, right and up. */
export function axes(pos: V3, look: V3) {
  const f = norm(sub(look, pos)),
    r = norm(cross(f, [0, 1, 0])),
    u = cross(r, f);
  return { f, r, u };
}

/**
 * The vertical field of view (degrees) that keeps every point inside `share` of the picture
 * (0.85 keeps it inside the middle 85%) from a camera at pos looking at look, at this aspect
 * (width over height). Points behind the camera are left out.
 */
export function fovToFit(pos: V3, look: V3, points: V3[], share: number, aspect: number) {
  const { f, r, u } = axes(pos, look);
  let need = 0;
  for (const p of points) {
    const d = sub(p, pos),
      z = dot(d, f);
    if (z < 0.5) continue;
    const tv = Math.abs(dot(d, u)) / z / share,
      th = Math.abs(dot(d, r)) / z / share / aspect;
    need = Math.max(need, tv, th);
  }
  return (2 * Math.atan(need)) / DEG;
}

/** Where a point lands on the screen, -1 to 1 across and up (outside that, off screen), and
 *  whether it is in front of the camera. */
export function project(pos: V3, look: V3, fov: number, aspect: number, p: V3) {
  const { f, r, u } = axes(pos, look),
    d = sub(p, pos),
    z = dot(d, f),
    t = Math.tan((fov * DEG) / 2);
  return { x: dot(d, r) / (z * t * aspect), y: dot(d, u) / (z * t), front: z > 0 };
}

/** The camera's heading on the floor, in the field's terms (0 toward +x, turning toward +z):
 *  the way "up" on the stick should push. */
export function yawOf(pos: V3, look: V3) {
  return Math.atan2(look[2] - pos[2], look[0] - pos[0]);
}

/** A held target that only moves once the new one is more than `dead` away on the floor. */
export class DeadZone {
  private at: V3 | null = null;
  constructor(private dead: number) {}
  of(p: V3, radius = this.dead) {
    if (!this.at || Math.hypot(p[0] - this.at[0], p[2] - this.at[2]) > radius) {
      // follow the edge of the zone rather than jumping to the point
      if (this.at) {
        const dx = p[0] - this.at[0],
          dz = p[2] - this.at[2],
          l = Math.hypot(dx, dz),
          k = (l - radius) / l;
        this.at = [this.at[0] + dx * k, p[1], this.at[2] + dz * k];
      } else this.at = [...p];
    } else this.at = [this.at[0], p[1], this.at[2]];
    return this.at;
  }
  reset() {
    this.at = null;
  }
}

/**
 * A zoom that only changes when the framing needs at least 10% more or less, and never faster
 * than `rate` degrees a second, so it never pumps on every pass.
 */
export class Zoom {
  private want: number;
  constructor(
    public fov: number,
    private rate = 6,
  ) {
    this.want = fov;
  }
  /** `must` is the least it can be and still show what has to stay on screen (the person's
   *  player, the ball): it widens to that quickly rather than at the comfortable rate. */
  to(need: number, dt: number, must = 0) {
    if (Math.abs(need - this.want) / this.want >= 0.1) this.want = need;
    const step = this.rate * dt;
    this.fov += Math.max(-step, Math.min(step, this.want - this.fov));
    // short of it: closes most of the gap in a tenth of a second, eased, never a jump
    if (this.fov < must)
      this.fov = Math.min(
        must,
        this.fov + Math.max(this.rate * 8 * dt, (must - this.fov) * (1 - Math.exp(-dt / 0.06))),
      );
    return this.fov;
  }
  snap(fov: number) {
    this.fov = this.want = fov;
  }
}

/**
 * The move from one of the screen's cameras to another (the free throw angle back to play, a
 * crew shot back to play): from where the picture was, eased over half a second, never a cut.
 * A move into a crew shot is a cut, as on a broadcast.
 */
export class PoseBlend {
  private src = '';
  private from: Pose | null = null;
  private t = 1;
  private shown: Pose | null = null;
  /** The pose to draw: `p` from the camera named `src`, blended in when that camera is new. */
  update(p: Pose, src: string, dt: number, cut = false): Pose {
    if (src !== this.src) {
      this.from = cut ? null : this.shown;
      this.t = 0;
      this.src = src;
    }
    let out = p;
    if (this.from) {
      this.t = Math.min(1, this.t + dt / BLEND);
      const e = this.t * this.t * (3 - 2 * this.t),
        a = this.from;
      out = {
        ...p,
        pos: lerp3(a.pos, p.pos, e),
        look: lerp3(a.look, p.look, e),
        fov: a.fov + (p.fov - a.fov) * e,
      };
      if (this.t >= 1) this.from = null;
    }
    this.shown = out;
    return out;
  }
  /** What was drawn last. */
  get last() {
    return this.shown;
  }
}
const BLEND = 0.5;

/** A short push in and settle (a dunk's impact beat): the share of fov taken off at time t. */
export function punch(t: number, depth = 0.02, attack = 0.1, settle = 0.4) {
  if (t < 0 || t > attack + settle) return 0;
  if (t < attack) return depth * (t / attack);
  const k = (t - attack) / settle;
  return depth * (1 - k * k * (3 - 2 * k));
}

/** An operator's sway: under the given degrees at about half a hertz, smooth. */
export function sway(t: number, deg: number): [number, number] {
  return [deg * Math.sin(t * Math.PI * 1.0) * 0.8, deg * Math.sin(t * Math.PI * 0.73 + 1.3) * 0.6];
}

/**
 * The angle the controls turn the stick by: the camera's heading, locked while the stick is held
 * and only re-read once it is let go or the camera has been steady for a moment, so a pan or a
 * flip in the middle of a run never bends the player's path.
 */
export class StickAngle {
  private locked: number | null = null;
  private last = 0;
  private steady = 0;
  private pushed = false;
  /** Each frame: the camera's heading now, whether the stick is pushed, and the frame time. */
  update(yaw: number, pushed: boolean, dt: number, settle = 0.4) {
    const turn = Math.abs(wrap(yaw - this.last));
    this.steady = turn < 0.002 ? this.steady + dt : 0;
    this.last = yaw;
    // read when the push starts, then held until it is let go or the camera settles
    if (!pushed || !this.pushed || this.locked === null || this.steady >= settle) this.locked = yaw;
    this.pushed = pushed;
    return this.locked;
  }
}
export function wrap(a: number) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/**
 * The stick in screen terms (x right, y up, -1 to 1) turned into the field's terms with the
 * camera's heading: up on the stick runs the way the camera looks. Returns the -100 to 100 the
 * engine takes.
 */
export function toField(sx: number, sy: number, yaw: number): [number, number] {
  const fx = Math.cos(yaw),
    fz = Math.sin(yaw),
    // the screen's right on the floor: forward crossed with up
    rx = -fz,
    rz = fx;
  const x = sy * fx + sx * rx,
    z = sy * fz + sx * rz;
  return [Math.round(x * 100), Math.round(z * 100)];
}
