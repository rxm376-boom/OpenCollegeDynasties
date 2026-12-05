// The football play camera (docs/LIVE_GAME.md, controls and camera). One rig solves a shot every
// frame from the subjects the moment names: must subjects never leave the middle 80% of the
// frame, should subjects join while the zoom stays inside the view's limits, and anything that
// can't fit becomes an edge marker. Position, aim and zoom each follow a critically damped spring,
// so nothing overshoots and nothing snaps during play. The heading (the way the camera faces) is
// the way the person's team attacks: it is set at a dead ball and never turns during a live play,
// so the stick, read against the screen, always means the same thing on the field. The Sideline
// preset faces across the field.
//
// Pure math in field yards (x down the field, y up, z across), no three.js: the screen copies the
// pose onto its camera. The rig only reads what the frame says players are already doing (their
// spots a second ahead), so it can never tip a result before it happens.
import { FIELD } from '../broadcast';
import type { Frame } from './football';
import { fovToFit, lerp3, type V3 } from './view-camera';

export type View = 'line' | 'carrier' | 'target' | 'read' | 'trench' | 'kick' | 'return' | 'block';
export type Preset = 'standard' | 'zoom' | 'wide' | 'sideline' | 'all-22';
export const PRESETS: Preset[] = ['standard', 'zoom', 'wide', 'sideline', 'all-22'];
/** One phase's camera: a preset and its height and distance, each 1 to 5 (3 as designed). */
export type CameraPick = { preset: Preset; height: number; distance: number };
export type CameraSettings = {
  offense: CameraPick;
  defense: CameraPick;
  kicking: CameraPick;
  /** A short shake on a big hit. */
  shake: boolean;
};
export type CameraUnit = Exclude<keyof CameraSettings, 'shake'>;
export const DEFAULT_CAMERA: CameraSettings = {
  offense: { preset: 'standard', height: 3, distance: 3 },
  defense: { preset: 'standard', height: 3, distance: 3 },
  kicking: { preset: 'standard', height: 3, distance: 3 },
  shake: true,
};
/** A level of 1 to 5 as a multiplier: 3 is the design's own number. */
const LEVEL = [0.8, 0.9, 1, 1.12, 1.25];
export const levelOf = (n: number) => LEVEL[Math.max(0, Math.min(4, Math.round(n) - 1))];

export type Weight = 'must' | 'should' | 'nice';
export type Subject = { x: number; y: number; z: number; weight: Weight; slot?: number };

/** What the screen knows about each slot that the frame doesn't carry. */
export type SlotInfo = { position: string; spot: string };

/** Everything the rig reads to pick a shot. */
export type Moment = {
  frame: Frame;
  /** The person's player, and his side in the frame (0 offense or kicking team, 1 defense). */
  me: number;
  side: 0 | 1;
  slots: SlotInfo[];
  /** Holding Read the Defense before the snap. */
  reading: boolean;
  watching?: boolean;
  /** The home sideline: the Sideline preset stands on it (-1 is field -z). */
  homeSide: 1 | -1;
};

/** A solved shot: where the camera wants to be. */
export type Shot = {
  view: View;
  preset: Preset;
  /** The way the camera faces on the field, radians from +x toward +z. */
  heading: number;
  /** The point it stands behind and its numbers. */
  anchor: [number, number];
  back: number;
  height: number;
  /** How far past the anchor it aims, along the heading. */
  ahead: number;
  aimY: number;
  fov: number;
  /** The most the fit may pull it back to fit its subjects. */
  maxScale: number;
  subjects: Subject[];
  /** Spring stiffness for this view: stiff for a runner, soft for a dropback. */
  stiffness: number;
};

export type Pose = {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  fov: number;
  /** A small roll and offset from a hit, already in the pose. */
  shake: number;
};

/** Where a subject sits on screen, -1 to 1 each way, and whether it is in front. */
export function project(p: Pose, aspect: number, x: number, y: number, z: number) {
  const fx = p.tx - p.x,
    fy = p.ty - p.y,
    fz = p.tz - p.z,
    fl = Math.hypot(fx, fy, fz) || 1,
    f = [fx / fl, fy / fl, fz / fl];
  // right = forward x up, up' = right x forward
  let rx = -f[2],
    rz = f[0];
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = -rz * f[1],
    uy = rz * f[0] - rx * f[2],
    uz = rx * f[1];
  const dx = x - p.x,
    dy = y - p.y,
    dz = z - p.z,
    cz = dx * f[0] + dy * f[1] + dz * f[2],
    cx = dx * rx + dz * rz,
    cy = dx * ux + dy * uy + dz * uz,
    t = Math.tan((p.fov * Math.PI) / 180 / 2);
  return {
    sx: cx / (Math.max(0.01, cz) * t * aspect),
    sy: cy / (Math.max(0.01, cz) * t),
    front: cz > 0.5,
  };
}

/** The middle of the frame every must subject stays in. */
export const SAFE = 0.8;

const BEHIND_STANDS_X = FIELD.half + FIELD.endzone + 12,
  BEHIND_STANDS_Z = FIELD.width / 2 + 14,
  POSTS_X = FIELD.half + FIELD.endzone,
  MIN_HEIGHT = 1.6,
  /** The height the camera aims at, in yards. */
  AIM_Y = 0.8,
  /** A player is about two yards tall: he may fill at most a third of the frame. */
  PLAYER = 2;

const DEEP = new Set(['FS', 'SS']);
const LINE = new Set(['OL', 'DL']);
const placeKick = (kind: Frame['kind']) => kind === 'field-goal' || kind === 'extra-point';
const throwLike = (f: Frame) => f.ball.state === 'pass' || f.ball.state === 'pitch';
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Keep both uprights and the space over the crossbar in the frame. */
function posts(attack: number): Subject[] {
  return [-3.1, 3.1].flatMap((z) =>
    [3.3, 15].map((y): Subject => ({ x: attack * POSTS_X, y, z, weight: 'must' })),
  );
}

function receiveSlot(f: Frame, x?: number, z = 0) {
  let best = 11,
    score = Infinity;
  for (let i = 11; i < f.players.length; i++) {
    const p = f.players[i];
    if (p.down) continue;
    const next =
      x === undefined ? -p.x * f.attack + Math.abs(p.z) * 0.1 : Math.hypot(p.x - x, p.z - z);
    if (next < score) {
      best = i;
      score = next;
    }
  }
  return best;
}

const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

/** Each slot's spot `t` seconds ahead on what he is doing now (the frame's one-second look). */
function ahead(f: Frame, slot: number, t: number): [number, number] {
  const p = f.players[slot],
    a = f.ahead[slot] ?? [p.x, p.z];
  return [p.x + (a[0] - p.x) * t, p.z + (a[1] - p.z) * t];
}
const at = (f: Frame, slot: number, weight: Weight, t = 0): Subject => {
  const [x, z] = t ? ahead(f, slot, t) : [f.players[slot].x, f.players[slot].z];
  return { x, y: 1, z, weight, slot };
};

/** The person's team's way: the offense attacks `attack`, the defense the other way. */
export const teamHeading = (f: Frame, side: 0 | 1) =>
  (side === 0 ? f.attack : -f.attack) > 0 ? 0 : Math.PI;

const isKick = (f: Frame) => f.kind !== 'scrimmage' && f.kind !== 'two-point';

export function cameraUnit(f: Frame, side: 0 | 1): CameraUnit {
  return isKick(f) ? 'kicking' : f.poss === side ? 'offense' : 'defense';
}

/**
 * The shot for this moment: the view the phase and the person's player call for, its subjects
 * and its numbers (the design's starting targets), then the preset's changes.
 */
export function pickShot(
  mo: Moment,
  cam: CameraSettings,
  profile = cameraUnit(mo.frame, mo.side),
): Shot {
  const f = mo.frame,
    me = f.players[mo.me],
    info = mo.slots[mo.me] ?? { position: '', spot: '' },
    heading = teamHeading(f, mo.side),
    hx = Math.cos(heading),
    // the person's side has the ball
    ours = (f.poss === 0) === (mo.side === 0),
    kickPlay = isKick(f),
    kicking = kickPlay && mo.side === 0,
    pick = cam[profile],
    eligible = f.eligible.filter((s) => s >= 0 && f.players[s]),
    ball = f.ball,
    subjects: Subject[] = [],
    speed = Math.hypot(me.vx, me.vz),
    isCarrier = f.carrier === mo.me,
    inAir = throwLike(f) && ball.landX !== undefined,
    kickInAir = ball.state === 'kick',
    loose = ball.state === 'loose';
  let view: View,
    returnFocus: [number, number] | null = null,
    back = 12,
    height = 9,
    aheadBy = 10,
    aimY = AIM_Y,
    fov = 40,
    stiffness = 4,
    maxScale = 1.8,
    anchor: [number, number] = [me.x, me.z];
  const mine = (w: Weight, t = 0) => subjects.push(at(f, mo.me, w, t));
  const add = (slot: number, w: Weight, t = 0) => slot >= 0 && subjects.push(at(f, slot, w, t));
  const qb = mo.slots.findIndex((x, i) => i < 11 && x.position === 'QB');
  const ballSubject = (w: Weight) =>
    subjects.push({ x: ball.x, y: Math.max(0.5, ball.y), z: ball.z, weight: w });

  const place = placeKick(f.kind),
    prePlay = f.phase === 'set' || f.phase === 'huddle',
    kickSetup =
      kickPlay &&
      (prePlay ||
        ball.state === 'snap' ||
        (ball.state === 'held' && f.poss === 0 && f.read !== 'open'));
  if (place && (kickInAir || kickSetup || ball.state === 'dead')) {
    view = kicking || kickInAir || mo.watching ? 'kick' : 'block';
  } else if (
    kickPlay &&
    (kickInAir || prePlay || ball.state === 'snap' || (!kicking && kickSetup))
  ) {
    const rush = f.kind === 'punt' && !kickInAir && Math.abs(me.x - f.scrimmage) < 15;
    view = kicking ? 'kick' : rush && !mo.watching ? 'block' : 'return';
  } else if (mo.watching) {
    view = f.carrier >= 0 ? 'carrier' : 'line';
  } else if (prePlay) {
    if (mo.side === 0) {
      const skill = ['RB', 'WR', 'TE'].includes(info.position);
      view = skill ? 'target' : 'line';
    } else view = LINE.has(info.position) ? 'trench' : 'read';
  } else if (isCarrier) view = 'carrier';
  else if (ours && f.read === 'pocket' && ball.holder === mo.me) view = 'line';
  else if (ours && !inAir && f.carrier < 0)
    view = ['RB', 'WR', 'TE'].includes(info.position) ? 'target' : 'line';
  else if (ours && inAir) view = 'target';
  else if (ours) view = 'carrier';
  else if (LINE.has(info.position) && me.partner >= 0 && f.carrier < 0) view = 'trench';
  else if (kickPlay && (f.kind === 'field-goal' || f.kind === 'extra-point') && !kicking)
    view = 'block';
  else view = 'read';

  // ---- each view's numbers and subjects
  if (mo.watching && !(kickPlay && ['kick', 'return', 'block'].includes(view))) {
    anchor = [ball.x, ball.z];
    back = 15;
    height = 11;
    aheadBy = 5;
    stiffness = 4;
    ballSubject('must');
    if (f.carrier >= 0) add(f.carrier, 'must', 0.35);
  } else if (view === 'line') {
    back = 12;
    height = 9;
    aheadBy = 10;
    stiffness = 2.6;
    anchor = [ball.x, ball.z];
    if (f.phase === 'set') {
      for (const s of eligible) add(s, 'must');
      for (let i = 11; i < 22; i++) if (DEEP.has(mo.slots[i]?.spot ?? '')) add(i, 'must');
      for (let i = 11; i < 22; i++)
        if (['LB', 'DL'].includes(mo.slots[i]?.position ?? '')) add(i, 'should');
      if (mo.reading) {
        // push in and tilt down on the secondary
        back *= 0.85;
        height *= 0.85;
        aheadBy = 14;
      }
    } else {
      mine('must');
      anchor = [me.x, me.z];
      for (const s of eligible) if (s !== mo.me && !f.players[s].down) add(s, 'should', 0.5);
      // a rusher past the line of scrimmage
      for (let i = 11; i < 22; i++) {
        const p = f.players[i];
        if (!p.down && (p.x - f.scrimmage) * f.attack < 0 && Math.hypot(p.x - me.x, p.z - me.z) < 9)
          add(i, 'must', 0.3);
      }
      // the deepest route sets the height: a quick game shows 15 yd, four verticals 35
      const deepest = eligible.reduce(
        (d, s) => Math.max(d, (f.players[s].x - f.scrimmage) * f.attack),
        10,
      );
      const rise = Math.max(0, Math.min(1, (deepest - 12) / 23));
      height = 9 + rise * 8;
      back = 12 + rise * 5;
      if (f.scramble) {
        // the scramble lowers toward the carrier's view, receivers still in reach
        height = 6;
        back = 9;
        stiffness = 5;
      }
    }
  } else if (view === 'carrier') {
    const open = f.read === 'open';
    back = open ? 9 : 7;
    height = open ? 7 : 4;
    aheadBy = 10;
    stiffness = 7;
    maxScale = 1.6;
    // the open field arrives before you reach it: half a second walking, a second at a sprint
    const t = 0.4 + Math.min(1, speed / 8) * 0.6;
    const [ax, az] = ahead(f, mo.me, t);
    // Keep the runner's feet clear of the bottom edge, even at a full sprint.
    anchor = [lerp(me.x, ax, 0.62), lerp(me.z, az, 0.7)];
    mine('must');
    if (ours && f.carrier >= 0 && !isCarrier) {
      const runner = f.players[f.carrier];
      anchor = [lerp(me.x, runner.x, 0.55), lerp(me.z, runner.z, 0.55)];
      const gap = Math.hypot(runner.x - me.x, runner.z - me.z);
      back = Math.max(back, 10 + gap * 0.35);
      height = Math.max(height, 8 + gap * 0.45);
      maxScale = 2.25;
      add(f.carrier, 'must');
    }
    // the nearest defenders in front, or the whole pursuit in the open field
    const them = mo.side === 0 ? [11, 22] : [0, 11];
    const front = [] as [number, number][];
    for (let i = them[0]; i < them[1]; i++) {
      const p = f.players[i];
      if (p.down) continue;
      const along = (p.x - me.x) * hx;
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      if ((open || along > -1) && d < (open ? 18 : 13)) front.push([i, d]);
    }
    front.sort((a, b) => a[1] - b[1]);
    for (const [i] of front.slice(0, open ? 4 : 2)) add(i, 'should', 0.3);
  } else if (view === 'target') {
    back = 8;
    height = 6;
    aheadBy = 12;
    stiffness = 5;
    mine('must', f.phase === 'live' ? 0.5 : 0);
    const man = nearestOf(f, mo.me, mo.side === 0 ? 11 : 0);
    add(man, 'must');
    if (qb >= 0) add(qb, 'should');
    const safety = [...Array(11).keys()]
      .map((i) => i + 11)
      .find((i) => DEEP.has(mo.slots[i]?.spot ?? ''));
    add(safety ?? -1, 'nice');
  } else if (view === 'read') {
    const pos = info.position,
      deep = DEEP.has(info.spot) && (me.x - f.scrimmage) * f.attack > 9,
      man = f.paths.find((p) => p.slot === mo.me)?.man ?? -1;
    if (f.phase === 'set') {
      back = 14;
      height = 10;
      aheadBy = 0;
      anchor = [me.x, me.z];
      for (const s of eligible) add(s, 'must');
      if (qb >= 0) add(qb, 'must');
      mine('must');
    } else {
      [back, height] = pos === 'LB' ? [12, 8] : deep ? [14, 13] : man >= 0 ? [10, 9] : [12, 11];
      aheadBy = 6;
      stiffness = 4.5;
      mine('must', 0.4);
      if (man >= 0 && !deep && pos !== 'LB') add(man, 'must', 0.4);
      else if (qb >= 0 && f.carrier < 0) add(qb, pos === 'LB' || deep ? 'must' : 'should');
      if (pos === 'LB' || deep || !inAir) ballSubject('must');
      if (deep) {
        const far = eligible.reduce(
          (b, s) =>
            (f.players[s].x - f.scrimmage) * f.attack >
            (b < 0 ? -99 : (f.players[b].x - f.scrimmage) * f.attack)
              ? s
              : b,
          -1,
        );
        add(far, 'must');
      }
      if (f.carrier >= 0) {
        // a declared runner: a pursuit frame, you and him and the space between, pulled back as
        // far as the trench view's to keep a run that gets by you in it
        add(f.carrier, 'must', 0.5);
        stiffness = 6;
        maxScale = Math.max(maxScale, 2.2);
      }
    }
  } else if (view === 'trench') {
    back = 6;
    height = 3.5;
    aheadBy = 8;
    stiffness = 6;
    maxScale = 2.2;
    mine('must');
    add(me.partner, 'must');
    ballSubject('must');
    if (f.carrier >= 0) {
      add(f.carrier, 'must', 0.3);
      // on a run the camera rises to the read height
      height = 8;
      back = 12;
    } else if (qb >= 0) add(qb, 'should');
  } else if (place && (view === 'kick' || view === 'block')) {
    const kicker = f.players[mo.slots.findIndex((s, i) => i < 11 && s.spot === 'K')],
      startX = kicker?.x ?? f.scrimmage - f.attack * 7,
      postX = f.attack * POSTS_X;
    // Give the rush unit a close read of the snap. As the kick gets away, crane back
    // toward the posts without changing the direction of the controls.
    const distance = (postX - startX) * f.attack;
    const finish = kickInAir
      ? clamp(((ball.x - startX) * f.attack - 2) / Math.max(5, distance * 0.48), 0, 1)
      : ball.state === 'dead' && !prePlay
        ? 1
        : 0;
    if (mo.side === 0) {
      anchor = [startX, (kicker?.z ?? me.z) * 0.45];
      back = 13;
      height = 7.5;
      aheadBy = (postX - startX) * f.attack * 0.44;
      fov = 46;
    } else {
      anchor = [lerp(f.scrimmage, postX, finish), lerp(me.z * 0.7, me.z * 0.25, finish)];
      back = lerp(12, 9, finish);
      height = lerp(8, 21, finish);
      aheadBy = lerp(6, Math.abs(f.scrimmage - postX) * 0.32, finish);
      fov = lerp(41, 54, finish);
    }
    aimY = mo.side === 0 ? (kickInAir ? 6 : 3.6) : 1.8;
    stiffness = mo.side === 0 ? 5.5 : 9;
    maxScale = 1.55;
    ballSubject('must');
    if (mo.side === 0 || finish >= 0.9) subjects.push(...posts(f.attack));
    if (!mo.watching && (!kickInAir || Math.abs(ball.x - startX) < 12)) mine('must');
    if (kicker) subjects.push({ x: kicker.x, y: 1, z: kicker.z, weight: 'should' });
  } else if (view === 'return' && f.kind !== 'onside') {
    const lx = ball.landX ?? f.kick?.aimX,
      lz = ball.landZ ?? f.kick?.aimZ,
      ret = receiveSlot(f, lx, lz),
      focus = mo.watching ? f.players[ret] : me;
    // Track the receiving end during flight. Fitting the entire kick's path makes the
    // returner too small to steer. Bring in the ball once it reaches his area.
    const dx = (lx ?? focus.x) - focus.x,
      dz = (lz ?? focus.z) - focus.z,
      ballDistance = Math.hypot(ball.x - focus.x, ball.z - focus.z),
      gathering = kickInAir && ballDistance < 28 && ball.y < 14;
    returnFocus = [focus.x, focus.z];
    anchor = [focus.x + clamp(dx, -5, 5) * 0.35, focus.z + clamp(dz, -5, 5) * 0.35];
    back = 11;
    height = 9;
    aheadBy = 8;
    aimY = kickInAir ? clamp(ball.y * 0.36, 1.8, 5.4) : 1.8;
    fov = 42;
    stiffness = 8;
    maxScale = 1.28;
    add(mo.watching ? ret : mo.me, 'must');
    subjects.push({ x: focus.x, y: 0, z: focus.z, weight: 'must' });
    if (gathering || pick.preset === 'all-22') ballSubject('must');
    if (Math.hypot(dx, dz) < 5 && lx !== undefined && lz !== undefined)
      subjects.push({ x: lx, y: 0, z: lz, weight: 'should' });
    for (let i = 0; i < 11; i++) {
      const p = f.players[i];
      if (Math.hypot(p.x - focus.x, p.z - focus.z) < 17) add(i, 'should');
    }
  } else if (view === 'kick' || view === 'return') {
    const onside = f.kind === 'onside',
      punt = f.kind === 'punt',
      receiving = view === 'return',
      lx = ball.landX ?? f.kick?.aimX,
      lz = ball.landZ ?? f.kick?.aimZ,
      ret = receiveSlot(f, onside ? (lx ?? f.scrimmage + 10 * f.attack) : lx, lz),
      downfield = f.players[ret],
      fieldX = clamp(lx ?? downfield.x, -POSTS_X + 1, POSTS_X - 1),
      fieldZ = clamp(lz ?? downfield.z, -FIELD.width / 2, FIELD.width / 2),
      span = Math.abs(ball.x - fieldX);
    if (receiving) {
      back = 12;
      height = 9;
      aheadBy = 8;
    } else {
      const progress = kickInAir ? clamp(Math.abs(ball.x - f.scrimmage) / 12, 0, 1) : 0;
      anchor = [lerp(me.x, ball.x, progress), lerp(me.z, ball.z, progress * 0.6)];
      back = onside ? 13 : lerp(13, 21, progress);
      height = onside ? 8 : lerp(11, 24, progress);
      aheadBy = onside ? 10 : lerp(18, 12, progress);
    }
    aimY = onside ? 1.8 : 6;
    fov = onside ? 43 : 44;
    stiffness = onside ? 6 : 7;
    maxScale = 2.4;
    if (!mo.watching) {
      mine(receiving || !kickInAir || onside ? 'must' : 'should');
      if (receiving) subjects.push({ x: me.x, y: 0, z: me.z, weight: 'must' });
    }
    ballSubject('must');
    add(ret, kickInAir && !onside ? 'must' : 'should');
    subjects.push({ x: fieldX, y: 0.2, z: fieldZ, weight: 'must' });
    if (!kickInAir && !onside) {
      // Leave vertical room before release so the camera is already open when the ball climbs.
      subjects.push({
        x: lerp(ball.x, fieldX, 0.52),
        y: span * (punt ? 0.29 : 0.24),
        z: lerp(ball.z, fieldZ, 0.52),
        weight: 'must',
      });
    }
  } else {
    back = 10;
    height = 7;
    aheadBy = 7;
    stiffness = 6;
    mine('must');
    ballSubject('must');
  }

  // ---- what every view adds: the option's key, the ball in the air, a loose ball, the goal
  // line and the sideline
  if (!mo.watching && ours && f.key >= 0) add(f.key, 'must');
  if (inAir && !kickPlay) {
    const x = ball.landX!,
      z = ball.landZ ?? ball.z;
    const subject = mo.watching ? ball : me;
    anchor = [lerp(subject.x, x, 0.34), lerp(subject.z, z, 0.36)];
    back = Math.max(back, 15);
    height = Math.max(height, 12);
    aimY = Math.min(5, 1.1 + ball.y * 0.32);
    maxScale = Math.max(2.35, maxScale);
    ballSubject('must');
    subjects.push({ x: ball.landX!, y: 1.5, z: ball.landZ ?? ball.z, weight: 'must' });
    if (f.target >= 0) add(f.target, 'must', 0.3);
    stiffness = Math.max(stiffness, 6);
    if (Math.abs(ball.landZ ?? 0) > FIELD.width / 2 - 3)
      subjects.push({
        x: ball.landX!,
        y: 0,
        z: Math.sign(ball.landZ ?? 1) * (FIELD.width / 2),
        weight: 'must',
      });
  }
  if (loose) {
    ballSubject('must');
    for (let i = 0; i < 22; i++) {
      const p = f.players[i];
      if (Math.hypot(p.x - ball.x, p.z - ball.z) < 10) add(i, 'should');
    }
  }
  // inside the ten: lower and tighter; inside the five the goal line is a must
  const toGoal = (FIELD.half - f.scrimmage * f.attack) as number;
  if (!kickPlay && ours && toGoal <= 10 && view !== 'carrier') {
    height *= 0.82;
    back *= 0.88;
  }
  if (!kickPlay && toGoal <= 5)
    subjects.push({ x: f.attack * FIELD.half, y: 0, z: ball.z, weight: 'must' });

  // ---- the preset
  const preset = pick.preset;
  const h = levelOf(pick.height),
    d = levelOf(pick.distance);
  let face = heading;
  if (preset === 'zoom') {
    back *= 0.7;
    height *= 0.75;
    fov += 4;
  } else if (preset === 'wide') {
    back *= 1.4;
    height *= 1.4;
    maxScale = Math.max(maxScale, 2.4);
    // the whole width and forty yards of depth
    subjects.push(
      { x: f.scrimmage, y: 0, z: -FIELD.width / 2, weight: 'should' },
      { x: f.scrimmage, y: 0, z: FIELD.width / 2, weight: 'should' },
    );
  } else if (preset === 'all-22') {
    const xs = f.players.map((p) => p.x);
    const lo = Math.min(ball.x, ...xs),
      hi = Math.max(ball.x, ...xs);
    // Center on the whole formation. Anchoring on the scrimmage line alone leaves
    // the players at the other end of a kick at the edge and forces a stadium-wide view.
    anchor = [(lo + hi) / 2, 0];
    back = 15;
    height = 24 + (hi - lo) * 0.38;
    aheadBy = 0;
    fov = 43;
    maxScale = 2.2;
    for (let i = 0; i < f.players.length; i++) add(i, 'must');
  } else if (preset === 'sideline') {
    face = mo.homeSide < 0 ? Math.PI / 2 : -Math.PI / 2;
    const bx = ball.landX ?? ball.x;
    anchor = [
      returnFocus?.[0] ?? (inAir || kickInAir ? (ball.x + bx) / 2 : ball.x),
      mo.homeSide * (FIELD.width / 2 + 8),
    ];
    back = 0;
    height = kickInAir ? 18 : 14;
    aheadBy = FIELD.width / 2 + 8 + (returnFocus?.[1] ?? ball.z) * -mo.homeSide;
    maxScale = Math.max(maxScale, 2.8);
    fov = 38;
    stiffness = Math.min(stiffness, 3.5);
  }
  if (preset !== 'sideline') {
    back *= d;
    height *= h;
  } else height *= h;
  // a sprint widens the lens a little and drops the camera half a yard
  const sprint = Math.max(0, Math.min(1, (speed - 6) / 3));
  if (view === 'carrier' && preset !== 'all-22') {
    fov += sprint * 4;
    height = Math.max(MIN_HEIGHT, height - sprint * 0.5);
    stiffness *= 1 - sprint * 0.3;
  }
  return {
    view,
    preset,
    heading: face,
    anchor,
    back,
    height,
    ahead: aheadBy,
    aimY,
    fov,
    maxScale,
    subjects,
    stiffness,
  };
}

/** Replay cameras use saved frames and the same field coordinates as live play. */
export function replayPose(
  angle: 'sideline' | 'end-zone' | 'free',
  f: Frame,
  aspect: number,
  orbit: { yaw: number; pitch: number; dist: number },
  next = f,
  t = 0,
): Pose {
  const ball = f.ball,
    here: V3 = [ball.x, ball.y, ball.z],
    b =
      ball.segment === next.ball.segment
        ? lerp3(here, [next.ball.x, next.ball.y, next.ball.z], t)
        : here;
  const subject = f.players[f.carrier >= 0 ? f.carrier : f.target],
    landing: V3 | null =
      (ball.state === 'kick' || throwLike(f)) && ball.landX !== undefined
        ? [clamp(ball.landX, -POSTS_X, POSTS_X), 1, ball.landZ ?? ball.z]
        : null;
  const place = placeKick(f.kind),
    target: V3 = place
      ? [f.attack * POSTS_X, 7, 0]
      : (landing ?? (subject ? [subject.x, 1.3, subject.z] : [b[0], 1, b[2]]));
  const aim = angle === 'free' ? b : lerp3(b, target, landing || place ? 0.46 : 0.35);
  if (angle === 'free') aim[1] = Math.max(1.2, aim[1]);
  else aim[1] = Math.max(1.2, aim[1] * 0.8);
  const points = [b, target];
  if (place) points.push(...posts(f.attack).map((p): V3 => [p.x, p.y, p.z]));
  else if (subject) points.push([subject.x, 1.4, subject.z]);
  let pos: V3, lens: number;
  if (angle === 'sideline') {
    const range = Math.abs(b[0] - target[0]);
    pos = [aim[0] - f.attack * 6, 8 + Math.min(17, range * 0.28), -(FIELD.width / 2 + 4)];
    lens = 31;
  } else if (angle === 'end-zone') {
    const rear = Math.min(f.attack * b[0], f.attack * target[0]);
    pos = [
      f.attack * clamp(rear - 19, -POSTS_X - 8, POSTS_X + 8),
      15 + aim[1] * 0.45,
      aim[2] * 0.4,
    ];
    lens = 35;
  } else {
    const { yaw, pitch, dist } = orbit;
    pos = [
      b[0] + Math.cos(yaw) * Math.cos(pitch) * dist,
      aim[1] + Math.sin(pitch) * dist,
      b[2] + Math.sin(yaw) * Math.cos(pitch) * dist,
    ];
    lens = 40;
  }
  pos[0] = clamp(pos[0], -BEHIND_STANDS_X, BEHIND_STANDS_X);
  pos[2] = clamp(pos[2], -BEHIND_STANDS_Z, BEHIND_STANDS_Z);
  pos[1] = Math.max(
    pos[1],
    MIN_HEIGHT,
    Math.abs(pos[0]) >= POSTS_X - 2
      ? 10 + 0.8 * Math.max(0, Math.abs(pos[0]) - POSTS_X)
      : MIN_HEIGHT,
  );
  const fov = angle === 'free' ? lens : clamp(fovToFit(pos, aim, points, 0.82, aspect), lens, 72);
  return { x: pos[0], y: pos[1], z: pos[2], tx: aim[0], ty: aim[1], tz: aim[2], fov, shake: 0 };
}

/** The defender nearest a player on the other side (his man in a target view). */
function nearestOf(f: Frame, slot: number, from: number) {
  const p = f.players[slot];
  let best = -1,
    far = Infinity;
  for (let i = from; i < from + 11; i++) {
    const q = f.players[i];
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < far) {
      far = d;
      best = i;
    }
  }
  return best;
}

/** The pose a shot wants at a zoom scale: behind its anchor along the heading, aimed ahead. */
export function poseOf(s: Shot, scale: number, shift: number): Pose {
  const hx = Math.cos(s.heading),
    hz = Math.sin(s.heading),
    // across the heading, toward its right
    rx = -hz,
    rz = hx;
  const ax = s.anchor[0] + rx * shift,
    az = s.anchor[1] + rz * shift;
  return {
    x: ax - hx * s.back * scale,
    y: s.height * scale,
    z: az - hz * s.back * scale,
    tx: ax + hx * s.ahead,
    ty: s.aimY,
    tz: az + hz * s.ahead,
    fov: s.fov,
    shake: 0,
  };
}

/**
 * Fits a shot to its subjects: the least pull-back (scale 1 up to the shot's most) that keeps
 * every must subject inside the safe zone, slid across so the subjects center, then should
 * subjects while they fit without pulling back past the most; nice ones only if already in. A
 * subject left out is marked at the edge of the frame by the screen.
 */
export function fit(s: Shot, aspect: number): { scale: number; shift: number; pose: Pose } {
  const must = s.subjects.filter((x) => x.weight === 'must'),
    should = s.subjects.filter((x) => x.weight === 'should');
  // slide across toward the middle of the must subjects, so a wide set doesn't need a zoom out
  const hx = Math.cos(s.heading),
    hz = Math.sin(s.heading),
    across = (x: Subject) => (x.x - s.anchor[0]) * -hz + (x.z - s.anchor[1]) * hx;
  let shift = 0;
  if (must.length) {
    const a = must.map(across),
      lo = Math.min(...a),
      hi = Math.max(...a);
    shift = Math.max(-12, Math.min(12, (lo + hi) / 2));
  }
  const inside = (set: Subject[], scale: number) => {
    const pose = clear(poseOf(s, scale, shift), s);
    return set.every((x) => {
      const q = project(pose, aspect, x.x, x.y, x.z);
      return q.front && Math.abs(q.sx) <= SAFE && Math.abs(q.sy) <= SAFE;
    });
  };
  const least = (set: Subject[], top: number) => {
    if (inside(set, 1)) return 1;
    let lo = 1,
      hi = top;
    if (!inside(set, hi)) return hi;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (inside(set, mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  let scale = least(must, s.maxScale);
  if (should.length && inside(must, scale)) {
    const withShould = least([...must, ...should], s.maxScale);
    if (inside([...must, ...should], withShould)) scale = withShould;
  }
  const pose = clear(poseOf(s, scale, shift), s);
  pose.fov = Math.max(pose.fov, framingLens(pose, must, aspect));
  return { scale, shift, pose };
}

function framingLens(p: Pose, points: Subject[], aspect: number) {
  return Math.min(
    76,
    fovToFit(
      [p.x, p.y, p.z],
      [p.tx, p.ty, p.tz],
      points.map(({ x, y, z }): V3 => [x, y, z]),
      0.84,
      aspect,
    ),
  );
}

/** Clearance: never under the minimum height, never in the stands or the goal posts. */
function clear(p: Pose, s: Shot): Pose {
  const q = { ...p };
  q.y = Math.max(MIN_HEIGHT, q.y);
  q.x = Math.max(-BEHIND_STANDS_X, Math.min(BEHIND_STANDS_X, q.x));
  q.z = Math.max(-BEHIND_STANDS_Z, Math.min(BEHIND_STANDS_Z, q.z));
  // From behind an end line, lift over the posts and the first rows of the end-zone stands.
  if (Math.abs(q.x) > POSTS_X - 2)
    q.y = Math.max(q.y, 10 + 0.8 * Math.max(0, Math.abs(q.x) - POSTS_X));
  // the person's own player never fills more than a third of the frame
  const t = Math.tan((q.fov * Math.PI) / 180 / 2),
    near = PLAYER / (2 * t * (1 / 3)) / 2;
  const [ax, az] = s.anchor,
    d = Math.hypot(q.x - ax, q.y - 1, q.z - az);
  if (d < near && d > 0.01) {
    const k = near / d;
    q.x = ax + (q.x - ax) * k;
    q.y = 1 + (q.y - 1) * k;
    q.z = az + (q.z - az) * k;
  }
  return q;
}

// ---------------------------------------------------------------------------------------------
// Motion: critically damped springs (no overshoot), one per part of the pose

/** One step of a critically damped spring toward `to` at stiffness `w` (per second). */
export function spring(x: number, v: number, to: number, w: number, dt: number): [number, number] {
  const k = w * w,
    f = 1 + 2 * dt * w,
    hk = dt * k,
    nv = (v + hk * (to - x)) / (f + dt * hk);
  return [x + dt * nv, nv];
}

/** The camera over time: the shot each frame, springs toward it, cuts only when told. */
export class Rig {
  pose: Pose | null = null;
  private v = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, fov: 0, scale: 0 };
  private scale = 1;
  /** The heading the screen reads the stick against. */
  heading = 0;
  shot: Shot | null = null;
  private whip = 0;
  private shakeLeft = 0;
  private shakeSize = 0;
  private lastMe = -1;
  private crane = 0;
  private time = 0;
  /** A switch asked for: the change of player it brings whips across instead of blending. */
  private switchWindow = 0;
  /** The first moment after the snap: the frame holds still before it follows the play. */
  private snapHold = 0;
  private wasLive = false;

  /** A hard cut: only at a dead ball, a replay or the start of a shot list. */
  cut(p: Pose, heading = this.heading, scale = this.scale) {
    this.pose = { ...p };
    this.heading = heading;
    this.scale = scale;
    for (const k of Object.keys(this.v) as (keyof typeof this.v)[]) this.v[k] = 0;
  }
  /** Crane down from the shot over the huddle into the line over 0.8 s, never a cut. */
  craneFrom(p: Pose, heading: number) {
    this.cut(p, heading);
    this.crane = 0.8;
  }
  /** A big hit shakes the frame a little, scaled by its force, for a few frames. */
  hit(force: number) {
    this.shakeLeft = 0.22;
    this.shakeSize = Math.max(0.05, Math.min(1, force));
  }
  /** The person asked for another player: when control lands on him, whip across to him. A
   *  change of player the play makes (a throw, a handoff) blends instead. */
  switching() {
    this.switchWindow = 0.4;
  }
  /** How much the whip pan of a switch is still blurring the frame, 0 to 1. */
  get blur() {
    return Math.max(0, this.whip / 0.25);
  }

  update(mo: Moment, cam: CameraSettings, aspect: number, dt: number, live: boolean): Pose {
    this.time += dt;
    const s = pickShot(mo, cam);
    this.shot = s;
    // a switch whips across fast instead of drifting
    if (this.lastMe >= 0 && mo.me !== this.lastMe && this.switchWindow > 0) {
      this.whip = 0.25;
      this.switchWindow = 0;
    }
    this.switchWindow = Math.max(0, this.switchWindow - dt);
    this.lastMe = mo.me;
    // a new rig starts facing the way its first shot does
    if (!this.pose) this.heading = s.heading;
    // the heading is fixed during a live play; it turns only at a dead ball (the Sideline preset
    // faces across the field and follows its own heading)
    if (!live || s.preset === 'sideline') {
      const d = wrapAngle(s.heading - this.heading);
      this.heading = wrapAngle(this.heading + d * Math.min(1, dt * (live ? 5 : 3)));
    }
    const fixed = { ...s, heading: this.heading };
    const solved = fit(fixed, aspect);
    if (!this.pose) {
      this.cut(solved.pose, this.heading, solved.scale);
      return this.pose!;
    }
    // the snap: hold still for 0.3 s while the play starts, then follow it
    const special = mo.frame.kind !== 'scrimmage' && mo.frame.kind !== 'two-point';
    if (special || throwLike(mo.frame)) this.snapHold = 0;
    else if (live && !this.wasLive) this.snapHold = 0.25;
    this.wasLive = live;
    if (this.snapHold > 0) {
      this.snapHold = Math.max(0, this.snapHold - dt);
      return this.pose;
    }
    let w = s.stiffness;
    if (this.whip > 0) {
      w = 14;
      this.whip = Math.max(0, this.whip - dt);
    }
    if (this.crane > 0) {
      w = Math.min(w, 5.5);
      this.crane = Math.max(0, this.crane - dt);
    }
    // zoom never pumps: widening is quick, tightening slow
    const zw = solved.scale > this.scale ? 9 : 1.9;
    [this.scale, this.v.scale] = spring(this.scale, this.v.scale, solved.scale, zw, dt);
    const target = clear(poseOf(fixed, this.scale, solved.shift), fixed);
    const goal = { ...solved.pose, x: target.x, y: target.y, z: target.z };
    const p = this.pose;
    for (const k of ['x', 'y', 'z', 'tx', 'ty', 'tz', 'fov'] as const) {
      const ww = k === 'fov' ? 4 : k.startsWith('t') ? w * 1.25 : w;
      [p[k], this.v[k]] = spring(p[k], this.v[k], goal[k], ww, dt);
    }
    p.y = Math.max(MIN_HEIGHT, p.y);
    // The rig eases into a wider composition, while the lens protects it in the meantime.
    const need = framingLens(
      p,
      fixed.subjects.filter((x) => x.weight === 'must'),
      aspect,
    );
    if (p.fov < need) {
      p.fov = Math.min(76, Math.max(p.fov, need));
      this.v.fov = Math.max(0, this.v.fov);
    }
    p.shake = 0;
    if (this.shakeLeft > 0 && cam.shake) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      const k = (this.shakeLeft / 0.22) * this.shakeSize;
      // a few pixels at most: a small wobble of the aim
      p.shake = Math.sin(this.time * 90) * 0.12 * k;
    }
    return p;
  }
}

/** The shot over the huddle the snap cranes down from: high and back behind the offense. */
export function huddlePose(f: Frame, heading: number): Pose {
  const hx = Math.cos(heading),
    hz = Math.sin(heading);
  return {
    x: f.ball.x - hx * 26,
    y: 24,
    z: f.ball.z - hz * 26,
    tx: f.ball.x + hx * 4,
    ty: 0,
    tz: f.ball.z + hz * 4,
    fov: 40,
    shake: 0,
  };
}

/** Which subjects the solved frame left out, with where each sits, for the edge markers. */
export function outside(p: Pose, aspect: number, subjects: Subject[]) {
  const out: { slot: number | undefined; sx: number; sy: number; weight: Weight }[] = [];
  for (const x of subjects) {
    const q = project(p, aspect, x.x, x.y, x.z);
    if (!q.front || Math.abs(q.sx) > 1 || Math.abs(q.sy) > 1)
      out.push({
        slot: x.slot,
        sx: q.front ? q.sx : -q.sx * 50,
        sy: q.front ? q.sy : -1,
        weight: x.weight,
      });
  }
  return out;
}
