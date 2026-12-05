// Basketball's presentation (docs/LIVE_GAME.md, Controls and camera): a virtual broadcast crew
// around the gameplay camera. Live play always stays on the person's gameplay camera
// (hoops-camera.ts); everything around it is shot from crew positions in the arena: dead-ball
// shots, the free throw angles, replays of the big plays, the game open with the lineups, and
// the halftime and final pull-outs. It reads engine frames and events and never changes the
// game. Every shot can be skipped.
import * as H from './hoops';
import type { CameraId, CameraSettings } from './hoops-camera';
import { FOOT_PLANT_LOOKBACK } from './pose-history';
import { fovToFit, lerp3, type Pose, type V3 } from './view-camera';

/** A lens's focal length (35 mm equivalent) to the vertical field of view, in degrees. */
export const lens = (mm: number) => (2 * Math.atan(12 / mm) * 180) / Math.PI;

const W = H.COURT.w / 2,
  SIDE = H.COURT.h / 2;

/** The crew's cameras, placed in the arena like a TV production. */
export const CREW = {
  /** The wire camera over the floor. */
  skycam: (x: number, z: number, up = 20): V3 => [x, up, z],
  /** Under each basket, a metre up. */
  robo: (end: 1 | -1): V3 => [end * (W + 1.4), 1, 0],
  /** On the backboard, looking down. */
  rim: (end: 1 | -1): V3 => [end * (H.HOOP_X + 0.35), 3.9, 0],
  /** In front of each bench, on the near sideline. */
  bench: (end: 1 | -1): V3 => [end * 4.5, 1.5, SIDE + 0.6],
};

/** A shot of the show: a pose over time, how long it runs, and the words the screen shows with
 *  it (a starter's name, the call). Replays carry the frames they play. */
export type Clip = {
  kind: 'crew' | 'replay';
  /** What it shows, for the screen's graphics. */
  what: 'open' | 'lineup' | 'tip' | 'foul' | 'half' | 'final' | 'reaction' | 'replay';
  seconds: number;
  pose: (t: number, aspect?: number, replayFrame?: number) => Pose;
  label?: string;
  /** A replay's frames, and which of them plays at time t (fractional, for slow motion). */
  frames?: H.HoopsFrame[];
  /** Earlier frames needed when a foot is already planted at the start of the clip. */
  footHistory?: H.HoopsFrame[];
  at?: (t: number) => number;
};

/** What kind of play a replay is of. */
type Big = 'dunk' | 'block' | 'three' | 'buzzer' | 'steal' | 'clutch';

/** How far back the screen keeps frames, in ticks (8 seconds), and how many of them a replay
 *  takes before its peak and after it. */
const KEEP = 8 * 60,
  BEFORE = 130,
  AFTER = 80;

export class HoopsShow {
  private ring: H.HoopsFrame[] = [];
  /** The big play waiting for the next dead ball, already cut into its clip. */
  private pending: {
    kind: Big;
    top: number;
    by: number;
    frames: H.HoopsFrame[];
    footHistory: H.HoopsFrame[];
  } | null = null;
  /** The big play being watched for: how many frames the screen had shown at its peak
   *  (`shown`), so its clip is cut by the frames held, whatever ticks they carry. */
  private watching: { kind: Big; by: number; at: number } | null = null;
  /** Frames the screen has shown. */
  private shown = 0;
  /** Who let his last shot go with a perfect release, for the rim cam's three. */
  private perfect = -1;
  private queue: Clip[] = [];
  private elapsed = 0;
  /** Seconds into the clip playing now. */
  private clock = 0;
  /** The home and away schools: slots 0–4 are home. */
  constructor(private teams: [string, string]) {}

  /** Every engine tick of live play: the frame and its events. */
  record(frame: H.HoopsFrame, events: H.HoopsEvent[]) {
    this.ring.push(frame);
    this.shown++;
    if (this.ring.length > KEEP) this.ring.shift();
    const last = this.ring[this.ring.length - 2];
    for (const e of events) {
      if (e.t === 'release') this.perfect = e.grade === 'perfect' ? e.by : -1;
      let kind = bigOf(e, frame, last, this.teams);
      // a three is only replayed off a perfect release
      if (kind === 'three' && (e.t !== 'make' || e.by !== this.perfect)) kind = null;
      if (kind && 'by' in e) this.watching = { kind, by: e.by, at: this.shown };
    }
    // a second and a bit after the peak, the clip is cut from what the screen holds
    const w = this.watching;
    if (w && this.shown - w.at >= AFTER) this.cut(w);
  }
  /** A big play's clip: the frames the screen holds from `BEFORE` before its peak on. */
  private cut(w: NonNullable<HoopsShow['watching']>) {
    const peak = this.ring.length - 1 - (this.shown - w.at),
      from = Math.max(0, peak - BEFORE);
    this.pending = {
      kind: w.kind,
      top: peak - from,
      by: w.by,
      frames: this.ring.slice(from),
      footHistory: this.ring.slice(Math.max(0, from - FOOT_PLANT_LOOKBACK), from),
    };
    this.watching = null;
  }

  /** The ball is dead: the replay of the big play since the last one, if there is one. At most
   *  one a dead ball. */
  deadBall() {
    // the dead ball came before the clip was cut: cut it now
    if (this.watching) this.cut(this.watching);
    const p = this.pending;
    this.pending = null;
    if (!p || p.frames.length < 30) return;
    this.queue.push(replay(p.kind, p.by, p.top, p.frames, p.footHistory, this.teams));
  }

  /** A foul's call: close on the fouled player with the call shown. */
  foul(frame: H.HoopsFrame, on: number, label: string) {
    const p = frame.players[on];
    if (!p) return;
    const subject: V3 = [p.x, 1.4, p.z],
      from: V3 = [p.x + 2.4, 1.6, p.z + (p.z < SIDE - 3 ? 3 : -3)];
    this.queue.push({
      kind: 'crew',
      what: 'foul',
      seconds: 1.5,
      label,
      pose: (t) => handheld(from, subject, 30, t),
    });
  }
  /** Halftime or the final horn: the skycam pulls out over the scoreboard. */
  pullOut(what: 'half' | 'final', label: string) {
    this.queue.push({
      kind: 'crew',
      what,
      seconds: 3,
      label,
      pose: (t) => {
        const k = ease(t / 3);
        return {
          pos: lerp3([0, 9, 10], CREW.skycam(0, 18, 26), k),
          look: [0, 1, 0],
          fov: lens(28),
          focus: 22,
        };
      },
    });
  }
  /**
   * The game open: the skycam flies in over the home crowd, the handheld walks down each line
   * with every starter's name, then the teams meet at the center circle for the tip.
   */
  open(frame: H.HoopsFrame, names: Record<number, string>, home: string) {
    this.queue.push({
      kind: 'crew',
      what: 'open',
      seconds: 6,
      label: home,
      pose: (t) => {
        const k = ease(t / 6);
        return {
          pos: lerp3([-(W + 16), 24, SIDE + 22], CREW.skycam(0, SIDE + 8, 11), k),
          look: lerp3([0, 4, 0], [0, 0.5, 0], k),
          fov: lens(24),
          focus: 30,
        };
      },
    });
    for (const p of frame.players) {
      const subject: V3 = [p.x, 1.6, p.z],
        side = p.z >= 0 ? 1 : -1,
        from: V3 = [p.x + 1.6, 1.65, p.z + side * 2.6];
      this.queue.push({
        kind: 'crew',
        what: 'lineup',
        seconds: 1,
        label: names[p.slot],
        pose: (t) => handheld(from, subject, 50, t),
      });
    }
  }
  /** Before the opening tip: center circle, six metres up from the person's bench side. */
  tip(seconds = 1.4) {
    this.queue.push({
      kind: 'crew',
      what: 'tip',
      seconds,
      pose: () => ({ pos: [0, 6, SIDE + 4], look: [0, 1.5, 0], fov: lens(40) }),
    });
  }

  /** The clip playing now, its time, or null for live play. */
  now(): { clip: Clip; t: number; elapsed: number } | null {
    const c = this.queue[0];
    return c ? { clip: c, t: this.clock, elapsed: this.elapsed } : null;
  }
  update(dt: number) {
    this.elapsed += dt;
    if (!this.queue.length) return;
    this.clock += dt;
    while (this.queue.length && this.clock >= this.queue[0].seconds) {
      this.clock -= this.queue[0].seconds;
      this.queue.shift();
    }
    if (!this.queue.length) this.clock = 0;
  }
  /** Any button: skip the clip playing (the open skips whole). */
  skip() {
    const c = this.queue[0];
    if (!c) return;
    if (c.what === 'open' || c.what === 'lineup')
      this.queue = this.queue.filter((x) => x.what !== 'open' && x.what !== 'lineup');
    else this.queue.shift();
    this.clock = 0;
  }
  busy() {
    return this.queue.length > 0;
  }
  clear() {
    this.queue = [];
    this.clock = 0;
  }
}

function ease(k: number) {
  const x = Math.max(0, Math.min(1, k));
  return x * x * (3 - 2 * x);
}
/** A handheld operator's shot: a slow drift, with the sway the screen adds. */
function handheld(from: V3, subject: V3, mm: number, t: number): Pose {
  return {
    pos: [from[0] + t * 0.15, from[1], from[2]],
    look: subject,
    fov: lens(mm),
    focus: Math.hypot(from[0] - subject[0], from[2] - subject[2]),
    sway: 0.25,
  };
}

/** Whether an event is a play worth a replay. */
function bigOf(
  e: H.HoopsEvent,
  f: H.HoopsFrame,
  before: H.HoopsFrame | undefined,
  teams: [string, string],
): Big | null {
  if (e.t === 'dunk' || e.t === 'alley-oop') return 'dunk';
  if (e.t === 'block') return 'block';
  if (e.t === 'steal') return 'steal';
  if (e.t === 'make') {
    if (f.clock <= 0.05 || (before && before.clock <= 0.3)) return 'buzzer';
    // a tying or go-ahead basket in the last minute
    if (f.period >= 2 && f.clock < 60) {
      const team = teams[e.by < 5 ? 0 : 1],
        mine = f.score[team] ?? 0,
        theirs = f.score[teams[e.by < 5 ? 1 : 0]] ?? 0;
      if (mine >= theirs && mine - e.points <= theirs) return 'clutch';
    }
    if (e.points === 3) return 'three';
  }
  return null;
}

/** A replay's length in seconds, where its peak lands, and the ticks either side of the peak
 *  shown at quarter speed. */
const REPLAY = 4.2,
  PEAK_AT = 0.6,
  SLOW = 10;
/** Frame and lens use one cursor, with the slower highlight timed on the source frames. */
function replayClock(frames: readonly H.HoopsFrame[], peak: number) {
  const map: number[] = [0];
  for (let i = 1; i < frames.length; i++) {
    const ticks = Math.max(1, frames[i].tick - frames[i - 1].tick);
    map.push(map[i - 1] + (ticks * (Math.abs(i - peak) <= SLOW ? 4 : 2)) / 60);
  }
  const last = map.length - 1;
  const total = map[last];
  const start = Math.max(0, Math.min(map[Math.min(peak, last)] - REPLAY * PEAK_AT, total - REPLAY));
  const seconds = Math.min(REPLAY, total - start);
  const at = (t: number) => {
    const cursor = start + Math.max(0, Math.min(seconds, t));
    let lo = 0,
      hi = last;
    while (hi - lo > 1) {
      const next = (lo + hi) >> 1;
      if (map[next] <= cursor) lo = next;
      else hi = next;
    }
    return lo + (cursor - map[lo]) / (map[lo + 1] - map[lo] || 1);
  };
  return { at, seconds };
}

/** A replay: half speed, with the highlight itself at quarter speed. */
function replay(
  kind: Big,
  by: number,
  top: number,
  frames: H.HoopsFrame[],
  footHistory: H.HoopsFrame[],
  teams: [string, string],
): Clip {
  const clock = replayClock(frames, top);
  const peak = frames[Math.min(top, frames.length - 1)];
  const actor = peak.players[by] ?? peak.players[0];
  const actorTeam = teams[actor.slot < 5 ? 0 : 1];
  const shootingTeam =
    peak.shooting || (kind === 'block' ? teams[actor.slot < 5 ? 1 : 0] : actorTeam);
  const end = peak.attack[shootingTeam] ?? (actor.x > 0 ? 1 : -1);
  const wing = actor.z < 0 ? -1 : 1;
  const rim: V3 = [end * H.HOOP_X, H.RIM_HEIGHT, 0];
  const point = (p: { x: number; y: number; z: number }, lift = 0): V3 => [p.x, p.y + lift, p.z];
  return {
    kind: 'replay',
    what: 'replay',
    seconds: clock.seconds,
    frames,
    footHistory,
    at: clock.at,
    pose: (t, aspect = 16 / 9, replayFrame = clock.at(t)) => {
      const index = Math.max(0, Math.min(frames.length - 1, replayFrame)),
        i = Math.floor(index),
        mix = index - i;
      const f = frames[i],
        next = frames[Math.min(i + 1, frames.length - 1)];
      const p = lerp3(
        point(f.players[actor.slot], 1.45),
        point(next.players[actor.slot], 1.45),
        mix,
      );
      const ball = lerp3(point(f.ball), point(next.ball), mix);
      // Widen before the shot rather than letting the lens hunt when the arc enters frame.
      const action = f.action;
      const receiving = action?.kind === 'pass' ? f.players[action.to] : undefined;
      const lead: V3 | undefined =
        action?.kind === 'pass'
          ? action.target
            ? [...action.target]
            : receiving
              ? point(receiving, 1.25)
              : undefined
          : undefined;
      let pos: V3, look: V3, base: number;
      let targets: V3[] = [p, ball, rim];
      if (kind === 'dunk' || kind === 'block') {
        // Look into the play from a raised baseline corner, clear of the basket support.
        const step = kind === 'dunk' ? 2.1 : 1.2;
        pos = [end * (W + step), kind === 'dunk' ? 3.2 : 4.4, wing * (SIDE - 0.5)];
        look = lerp3(lerp3(p, ball, 0.45), rim, 0.4);
        base = 36;
      } else if (kind === 'steal') {
        const trail = peak.attack[actorTeam] ?? 1;
        pos = [p[0] - trail * 5, 4.2, wing * (SIDE + 0.8)];
        look = lerp3(p, ball, 0.5);
        targets = [p, ball, ...(lead ? [lead] : [])];
        base = 35;
      } else {
        // Stay off the shooter's shoulder and carry the ball through to the rim.
        pos = [p[0] - end * 4.5, 3.7, p[2] + wing * 4.2];
        look = lerp3(lerp3(p, rim, 0.53), ball, 0.24);
        base = 34;
      }
      look[1] = Math.max(1.4, look[1]);
      const wide = fovToFit(pos, look, targets, 0.82, aspect);
      if (wide > 58) {
        // Pull back along the line of sight to hold the action and keep a natural lens.
        const distance = Math.min(1, Math.max(0, (wide - 58) / 82));
        pos = lerp3(pos, look, -distance);
      }
      return {
        pos,
        look,
        fov: Math.max(base, fovToFit(pos, look, targets, 0.82, aspect)),
        focus: Math.hypot(look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]),
      };
    },
  };
}

/** Different rigs still share the same stripe, basket and flight framing. */
const FREE_THROW_RIGS: Record<CameraId, { mine: V3; other: V3; lens: [number, number] }> = {
  game: { mine: [4.8, 3.5, -1.5], other: [0.7, 3.45, SIDE - 0.7], lens: [36, 41] },
  close: { mine: [3.55, 2.8, -2.1], other: [0.6, 3.05, SIDE - 1.25], lens: [34, 39] },
  broadcast: { mine: [1.9, 5.8, SIDE + 3.8], other: [1.9, 5.8, SIDE + 3.8], lens: [34, 34] },
  sideline: { mine: [1.9, 4.4, SIDE + 5.6], other: [1.9, 4.4, SIDE + 5.6], lens: [34, 34] },
};

function freeThrowSubjects(f: H.HoopsFrame) {
  if (f.phase !== 'free-throw' || f.ball.state === 'rim' || f.ball.state === 'loose') return null;
  const b = f.ball;
  const end = f.attack[f.shooting || f.possession] ?? (b.x < 0 ? -1 : 1);
  const stripe = end * (W - H.FT_LINE);
  const actor =
    f.freeThrow?.shooter ??
    (f.action?.kind === 'shot' ? f.action.by : (f.meter?.by ?? f.shooter));
  let shooter = f.players[actor] ?? f.players[b.controller];
  if (!shooter) {
    let near = Infinity;
    for (const p of f.players) {
      const d = Math.hypot(p.x - stripe, p.z);
      if (d < near) [near, shooter] = [d, p];
    }
  }
  const rim: V3 = [end * H.HOOP_X, H.RIM_HEIGHT, 0];
  const x = shooter?.x ?? stripe,
    z = shooter?.z ?? 0,
    y = shooter?.y ?? 0;
  const targets: V3[] = [[x, y + 1.9, z], [x, y + 0.12, z], [b.x, b.y, b.z], rim];
  // Keeping the lead in the shot avoids a sudden zoom on the catch.
  const official = f.freeThrow && f.officials?.[0];
  if (official) targets.push([official.x, 1.9, official.z], [official.x, 0.1, official.z]);
  if (b.state === 'shot' && b.vy > 0) {
    const t = Math.min(0.4, b.vy / H.GRAVITY);
    targets.push([b.x + b.vx * t, b.y + b.vy * t - (H.GRAVITY * t * t) / 2, b.z + b.vz * t]);
  } else if (b.state !== 'shot') targets.push([(stripe + rim[0]) / 2, 4.8, 0]);
  return { end, stripe, targets };
}

/** Keep the free throw setup and release readable from either team's end. */
export function freeThrowPose(
  f: H.HoopsFrame,
  mine: boolean,
  aspect = 16 / 9,
  settings?: CameraSettings,
): Pose | null {
  const shot = freeThrowSubjects(f);
  if (!shot) return null;
  const { end, stripe, targets } = shot;
  const rig = FREE_THROW_RIGS[settings?.camera ?? 'game'];
  const [back, high, side] = mine ? rig.mine : rig.other;
  const pos: V3 = [
    stripe - end * back,
    high * (1 + 0.1 * ((settings?.height ?? 2) - 2)),
    settings?.reverse ? -side : side,
  ];
  const look: V3 = [stripe + end * 2.65, 2.15, 0];
  const lens = rig.lens[mine ? 0 : 1] * (1 - 0.07 * ((settings?.zoom ?? 2) - 2));
  return { pos, look, fov: Math.max(lens, fovToFit(pos, look, targets, 0.83, aspect)) };
}

/** A blended transition has intermediate lens poses that also need to hold the shot. */
export function fitFreeThrowPose(pose: Pose, f: H.HoopsFrame, aspect: number): Pose {
  const shot = freeThrowSubjects(f);
  if (!shot) return pose;
  const fov = fovToFit(pose.pos, pose.look, shot.targets, 0.86, aspect);
  return fov > pose.fov ? { ...pose, fov } : pose;
}
