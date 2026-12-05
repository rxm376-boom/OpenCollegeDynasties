// Choreographs one broadcast shot into per-frame player and ball positions. The logged result
// fixes the outcome (who carries, where the ball is caught and where it is dead); this module
// only decides how 22 players get there. Scripted actors (passer, carrier, receiver, returner,
// tackler) hit exact marks, everyone else steers: blockers mirror rushers, defenders pursue.
// Output is in field coordinates (see broadcast.ts), sampled at FPS, so a replay is free.
import { FIELD, random, type Shot } from './broadcast';
import { FORMATION, liveCall } from './playbook';
import { alignAgainst } from './plays';

export const FPS = 30;
/** 0 set in a stance, 1 upright (running when moving), 2 on the ground, 3 celebrating, 4 kneeling. */
export type Pose = 0 | 1 | 2 | 3 | 4;
export type Actor = {
  team: string;
  offense: boolean;
  role: string;
  x: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  pose: Uint8Array;
};
export type Track = {
  frames: number;
  /** Seconds from the snap (or kick approach) to the whistle, and to the end of the shot. */
  dead: number;
  length: number;
  throwAt: number | null;
  kickAt: number | null;
  /** Ball kicked end over end (kicks) rather than thrown in a spiral. */
  kicked: boolean;
  actors: Actor[];
  ball: { x: Float32Array; y: Float32Array; z: Float32Array };
  /** Actor index holding the ball in each frame, or -1 while it is in the air or loose. */
  holder: Int8Array;
  /** Actor index of the player who made the play (carrier, receiver or returner). */
  star: number;
};
type P = { u: number; v: number };
type Key = { t: number; u: number; v: number };
type Role = {
  team: string;
  offense: boolean;
  role: string;
  u: number;
  v: number;
};
type Meet = { t: number; target: number; offset?: P; down: boolean };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const dist = (a: P, b: P) => Math.hypot(a.u - b.u, a.v - b.v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => k * k * (3 - 2 * k);
const SIDELINE = FIELD.width / 2;

/** A time-keyed path through marks, smoothed with Hermite tangents. */
function path(keys: Key[]) {
  const k = keys.slice().sort((a, b) => a.t - b.t);
  const tangent = (i: number) => {
    if (i === 0) return { u: 0, v: 0 };
    const a = k[Math.max(0, i - 1)],
      b = k[Math.min(k.length - 1, i + 1)],
      dt = Math.max(0.05, b.t - a.t),
      scale = i === k.length - 1 ? 0.35 : 1;
    return { u: ((b.u - a.u) / dt) * scale, v: ((b.v - a.v) / dt) * scale };
  };
  const m = k.map((_, i) => tangent(i));
  return (t: number): P => {
    if (t <= k[0].t) return { u: k[0].u, v: k[0].v };
    const last = k[k.length - 1];
    if (t >= last.t) return { u: last.u, v: last.v };
    let i = 0;
    while (k[i + 1].t < t) i++;
    const a = k[i],
      b = k[i + 1],
      h = b.t - a.t,
      s = (t - a.t) / h,
      s2 = s * s,
      s3 = s2 * s,
      h00 = 2 * s3 - 3 * s2 + 1,
      h10 = s3 - 2 * s2 + s,
      h01 = -2 * s3 + 3 * s2,
      h11 = s3 - s2;
    return {
      u: h00 * a.u + h10 * h * m[i].u + h01 * b.u + h11 * h * m[i + 1].u,
      v: h00 * a.v + h10 * h * m[i].v + h01 * b.v + h11 * h * m[i + 1].v,
    };
  };
}
/** Marks for a run from a to b at a given speed, starting at time t, with an optional cut. */
function run(from: Key, to: P, speed: number, cut = 0): Key[] {
  const d = dist(from, to),
    t1 = from.t + Math.max(0.35, d / speed);
  if (d < 8 || !cut) return [from, { t: t1, ...to }];
  const mid = { u: lerp(from.u, to.u, 0.45), v: lerp(from.v, to.v, 0.45) + cut };
  return [from, { t: from.t + (t1 - from.t) * 0.45, ...mid }, { t: t1, ...to }];
}
const spread = (n: number, gap: number) =>
  Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * gap);

/** Roster positions as the broadcast's roles. */
const ROLE: Record<string, string> = {
  QB: 'QB',
  RB: 'RB',
  WR: 'WR',
  TE: 'TE',
  OL: 'OL',
  DL: 'DL',
  LB: 'LB',
  CB: 'CB',
  S: 'S',
};
/** Everyone where the called formation and the defensive call line them up. */
function calledFormation(s: Shot, L: number, b: number) {
  const f = s.formationId ? FORMATION[s.formationId] : undefined,
    call = s.callId ? liveCall(s.callId) : undefined;
  if (!f || !call) return null;
  const side = s.side || 1,
    v = (z: number) => clamp(b + z * side, -25, 25);
  return {
    off: f.players.map(
      (p): Role => ({
        team: s.offense,
        offense: true,
        role: ROLE[p.position],
        u: L + p.at.x,
        v: v(p.at.z),
      }),
    ),
    def: alignAgainst(call, f).map(
      (p): Role => ({
        team: s.defense,
        offense: false,
        role: ROLE[p.position],
        u: Math.min(109, L + p.at.x),
        v: v(p.at.z),
      }),
    ),
  };
}

function scrimmageFormation(s: Shot, L: number, b: number) {
  const called = calledFormation(s, L, b);
  if (called) return called;
  const off: Role[] = [],
    def: Role[] = [],
    O = s.offense,
    D = s.defense;
  const shotgun = /Shotgun|Empty/.test(s.formation),
    pistol = /Pistol/.test(s.formation),
    rbs = Number(s.personnel[0]) || 1,
    tes = Number(s.personnel[1]) || 0,
    wrs = Math.max(0, 5 - rbs - tes),
    side = s.side || 1;
  for (const k of spread(5, 1.3))
    off.push({ team: O, offense: true, role: 'OL', u: L - 0.7, v: b + k });
  off.push({
    team: O,
    offense: true,
    role: 'QB',
    u: shotgun ? L - 5 : pistol ? L - 4 : L - 1.2,
    v: b,
  });
  for (let i = 0; i < rbs; i++) {
    const at: P =
      rbs === 2
        ? /I formation/.test(s.formation)
          ? { u: L - (i ? 7 : 4.3), v: b }
          : { u: L - 5, v: b + (i ? -2.2 : 2.2) }
        : shotgun
          ? { u: L - 5, v: b + 1.6 * side }
          : pistol
            ? { u: L - 7, v: b }
            : { u: L - 6.5, v: b };
    off.push({ team: O, offense: true, role: 'RB', ...at });
  }
  for (let i = 0; i < tes; i++)
    off.push({ team: O, offense: true, role: 'TE', u: L - 0.9, v: b + (i ? -4 : 4) * side });
  const lanes = [-17, 17, 10 * side, -10 * side].slice(0, wrs);
  for (const lane of lanes)
    off.push({
      team: O,
      offense: true,
      role: 'WR',
      u: L - (Math.abs(lane) > 12 ? 0.8 : 1.6),
      v: clamp(lane + b * 0.35, -23, 23),
    });
  const [dl, lb, db] = s.defensePersonnel.split(/[–-]/).map(Number),
    safeties = clamp(s.shell, 1, 2),
    corners = Math.max(0, (db || 4) - safeties),
    top = 109;
  for (const k of spread(dl || 4, dl >= 5 ? 2.3 : 2.6))
    def.push({ team: D, offense: false, role: 'DL', u: Math.min(top, L + 1), v: b + k });
  for (const k of spread(lb || 3, 4.2))
    def.push({ team: D, offense: false, role: 'LB', u: Math.min(top, L + 4.5), v: b + k });
  const marks = off
    .filter((r) => r.role === 'WR' || r.role === 'TE')
    .sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
  for (let i = 0; i < corners; i++) {
    const m = marks[i] || { v: (i % 2 ? -1 : 1) * 12, role: 'WR' };
    def.push({
      team: D,
      offense: false,
      role: 'CB',
      u: Math.min(top, L + (m.role === 'TE' ? 5 : 6)),
      v: m.v - Math.sign(m.v) * 0.6,
    });
  }
  for (const k of safeties === 1 ? [0] : [-9, 9])
    def.push({
      team: D,
      offense: false,
      role: 'S',
      u: Math.min(top, L + (safeties === 1 ? 13 : 12)),
      v: b * 0.4 + k,
    });
  while (def.length < 11)
    def.push({ team: D, offense: false, role: 'LB', u: Math.min(top, L + 5), v: b });
  return { off: off.slice(0, 11), def: def.slice(0, 11) };
}

function kickoffFormation(s: Shot) {
  const off: Role[] = [],
    def: Role[] = [],
    R = s.offense,
    K = s.defense;
  for (const v of [-22, -17, -12, -7, -3, 3, 7, 12, 17, 22])
    def.push({ team: K, offense: false, role: 'KC', u: 66, v });
  def.push({ team: K, offense: false, role: 'K', u: 72, v: -1 });
  for (const v of [-16, -8, 0, 8, 16]) off.push({ team: R, offense: true, role: 'KR', u: 53, v });
  for (const v of [-10, 0, 10]) off.push({ team: R, offense: true, role: 'KR', u: 40, v });
  off.push({ team: R, offense: true, role: 'KR', u: 22, v: 0 });
  off.push({ team: R, offense: true, role: 'KR', u: Math.max(-6, s.air) + 3, v: 7 });
  off.push({ team: R, offense: true, role: 'RET', u: Math.max(-6, s.air) - 1, v: -2 });
  return { off, def };
}
function puntFormation(s: Shot, L: number, b: number) {
  const off: Role[] = [],
    def: Role[] = [],
    O = s.offense,
    D = s.defense;
  for (const k of spread(5, 1.3))
    off.push({ team: O, offense: true, role: 'OL', u: L - 0.7, v: b + k });
  for (const k of [-4, 4]) off.push({ team: O, offense: true, role: 'TE', u: L - 1.4, v: b + k });
  for (const k of [-20, 20]) off.push({ team: O, offense: true, role: 'G', u: L - 0.8, v: k });
  off.push({ team: O, offense: true, role: 'PP', u: L - 5, v: b + 1 });
  off.push({ team: O, offense: true, role: 'P', u: L - 14, v: b });
  for (const k of spread(8, 1.6))
    def.push({ team: D, offense: false, role: 'DL', u: L + 1, v: b + k });
  for (const k of [-19, 19]) def.push({ team: D, offense: false, role: 'CB', u: L + 1.5, v: k });
  def.push({
    team: D,
    offense: false,
    role: 'RET',
    u: Math.min(108, L + 40),
    v: clamp(b, -10, 10),
  });
  return { off, def };
}
function kickFormation(s: Shot, L: number, b: number) {
  const off: Role[] = [],
    def: Role[] = [],
    O = s.offense,
    D = s.defense;
  for (const k of spread(5, 1.3))
    off.push({ team: O, offense: true, role: 'OL', u: L - 0.7, v: b + k });
  for (const k of [-3.8, 3.8, -5.2, 5.2])
    off.push({
      team: O,
      offense: true,
      role: 'TE',
      u: L - (Math.abs(k) > 4 ? 1.6 : 1.1),
      v: b + k,
    });
  off.push({ team: O, offense: true, role: 'H', u: L - 7, v: b });
  off.push({ team: O, offense: true, role: 'K', u: L - 9.5, v: b - 1.3 });
  for (const k of spread(9, 1.45))
    def.push({ team: D, offense: false, role: 'DL', u: Math.min(109, L + 1), v: b + k });
  for (const k of [-5, 5])
    def.push({ team: D, offense: false, role: 'S', u: Math.min(109, L + 8), v: b + k });
  return { off, def };
}

type Plan = {
  roles: Role[];
  scripts: Map<number, (t: number) => P>;
  /** Ball: held by an actor, or flying from a point to a point. */
  ball: (
    | { t0: number; t1: number; holder: number }
    | {
        t0: number;
        t1: number;
        from: P & { h: number };
        to: P & { h: number };
        apex: number;
        bounce?: boolean;
      }
  )[];
  dead: number;
  star: number;
  throwAt: number | null;
  kickAt: number | null;
  kicked: boolean;
  rushTarget: number;
  pursuit: number;
  defenseChases: boolean;
  tackle: { carrier: number; down: boolean } | null;
  downs: { actor: number; t: number }[];
  kneel: { actor: number; t: number } | null;
  celebrate: { actor: number; t: number } | null;
  shed: number;
  falseStart: number;
};

function choreograph(s: Shot, positions: Record<string, string>): Plan {
  const r = random(s.seed ^ 0x9e3779b9),
    L = s.los,
    b = s.dir * s.z0,
    endV = s.dir * s.z1,
    end = s.end,
    roles: Role[] = [];
  const scripts = new Map<number, (t: number) => P>(),
    ball: Plan['ball'] = [],
    downs: Plan['downs'] = [];
  const plan: Plan = {
    roles,
    scripts,
    ball,
    dead: 1,
    star: -1,
    throwAt: null,
    kickAt: null,
    kicked: false,
    rushTarget: -1,
    pursuit: -1,
    defenseChases: true,
    tackle: null,
    downs,
    kneel: null,
    celebrate: null,
    shed: 1.6,
    falseStart: -1,
  };
  const idx = (pred: (x: Role) => boolean, from = 0) => {
    for (let i = from; i < roles.length; i++) if (pred(roles[i])) return i;
    return -1;
  };
  const at = (i: number): Key => ({ t: 0, u: roles[i].u, v: roles[i].v });
  const scoring = !!s.touchdown;
  // A carrier who reaches the end zone celebrates; one in bounds goes down with the tackler.
  const finish = (carrier: number, t: number) => {
    plan.dead = t;
    plan.star = carrier;
    if (scoring) plan.celebrate = { actor: carrier, t };
    else if (s.outOfBounds) plan.tackle = { carrier, down: false };
    else plan.tackle = { carrier, down: true };
  };

  if (s.kind === 'kickoff' || s.kind === 'onside') {
    const f = kickoffFormation(s);
    roles.push(...f.off, ...f.def);
    const kicker = idx((x) => x.role === 'K'),
      ret = idx((x) => x.role === 'RET'),
      kickT = 1.0;
    plan.kicked = true;
    plan.kickAt = kickT;
    plan.pursuit = ret;
    scripts.set(kicker, path([at(kicker), { t: kickT, u: 65.4, v: 0 }, { t: 2.2, u: 58, v: 2 }]));
    ball.push({
      t0: 0,
      t1: kickT,
      from: { u: 65, v: 0, h: 0.25 },
      to: { u: 65, v: 0, h: 0.25 },
      apex: 0,
    });
    if (s.kind === 'onside') {
      const land = { u: s.end, v: (r() - 0.5) * 10 },
        tRec = kickT + 1.5,
        recoverer = s.turnover
          ? idx((x) => x.role === 'KC' && Math.abs(x.v) < 8)
          : idx((x) => x.role === 'KR');
      ball.push({
        t0: kickT,
        t1: tRec,
        from: { u: 65, v: 0, h: 0.25 },
        to: { ...land, h: 0.2 },
        apex: 2,
        bounce: true,
      });
      scripts.set(recoverer, path([at(recoverer), { t: tRec, ...land }]));
      ball.push({ t0: tRec, t1: 99, holder: recoverer });
      plan.dead = tRec + 0.3;
      plan.star = recoverer;
      plan.pursuit = recoverer;
      downs.push({ actor: recoverer, t: tRec + 0.2 });
      return plan;
    }
    const land = { u: s.air, v: s.touchback ? 0 : clamp((r() - 0.5) * 14, -12, 12) },
      hang = 3.6 + r() * 0.6,
      tCatch = kickT + hang;
    ball.push({
      t0: kickT,
      t1: tCatch,
      from: { u: 65, v: 0, h: 0.25 },
      to: { ...land, h: 1.3 },
      apex: 24 + r() * 6,
    });
    const settle: Key = { t: tCatch - 0.6, u: land.u - 1.2, v: land.v };
    if (s.touchback) {
      scripts.set(ret, path([at(ret), settle, { t: tCatch, ...land }]));
      ball.push({ t0: tCatch, t1: 99, holder: ret });
      plan.kneel = { actor: ret, t: tCatch + 0.3 };
      plan.dead = tCatch + 0.6;
      plan.star = ret;
      plan.defenseChases = false;
      return plan;
    }
    const target = { u: end, v: endV };
    scripts.set(
      ret,
      path([
        at(ret),
        settle,
        { t: tCatch, ...land },
        ...run({ t: tCatch, ...land }, target, 8.2, (r() - 0.5) * 12).slice(1),
      ]),
    );
    ball.push({ t0: tCatch, t1: 99, holder: ret });
    finish(ret, tCatch + Math.max(0.5, dist(land, target) / 8.2));
    return plan;
  }

  if (s.kind === 'punt') {
    const f = puntFormation(s, L, b);
    roles.push(...f.off, ...f.def);
    const punter = idx((x) => x.role === 'P'),
      ret = idx((x) => x.role === 'RET'),
      snapT = 0.75,
      kickT = 1.7,
      land = { u: s.air, v: clamp(b + (r() - 0.5) * 22, -20, 20) },
      tLand = kickT + 4 + r() * 0.5;
    plan.kicked = true;
    plan.kickAt = kickT;
    plan.pursuit = ret;
    ball.push({
      t0: 0,
      t1: snapT,
      from: { u: L, v: b, h: 0.3 },
      to: { u: L - 14, v: b, h: 1.1 },
      apex: 1.3,
    });
    ball.push({ t0: snapT, t1: kickT, holder: punter });
    ball.push({
      t0: kickT,
      t1: tLand,
      from: { u: L - 12.5, v: b, h: 1.2 },
      to: { ...land, h: 1.3 },
      apex: 20 + r() * 6,
    });
    scripts.set(
      punter,
      path([
        at(punter),
        { t: snapT, u: L - 14, v: b },
        { t: kickT, u: L - 12.6, v: b },
        { t: 3.2, u: L - 7, v: b },
      ]),
    );
    scripts.set(
      ret,
      path([
        at(ret),
        { t: tLand - 1.2, u: land.u + 1.5, v: land.v },
        { t: tLand, u: land.u + 0.4, v: land.v },
      ]),
    );
    if (s.touchback) {
      ball[ball.length - 1] = {
        t0: kickT,
        t1: tLand,
        from: { u: L - 12.5, v: b, h: 1.2 },
        to: { ...land, h: 0 },
        apex: 20,
      };
      ball.push({
        t0: tLand,
        t1: tLand + 0.8,
        from: { ...land, h: 0 },
        to: { u: land.u + 3, v: land.v, h: 0 },
        apex: 1.5,
        bounce: true,
      });
      scripts.set(ret, path([at(ret), { t: tLand, u: land.u - 6, v: land.v + 3 }]));
      plan.dead = tLand + 0.9;
      plan.star = punter;
      plan.defenseChases = false;
      return plan;
    }
    // The returner catches it, then returns toward the punting team's goal (decreasing u).
    const target = { u: end, v: endV };
    ball.push({ t0: tLand, t1: 99, holder: ret });
    if (Math.abs(land.u - end) < 0.6) {
      scripts.set(
        ret,
        path([at(ret), { t: tLand - 1.2, u: land.u + 1.5, v: land.v }, { t: tLand, ...land }]),
      );
      plan.dead = tLand + 0.4;
      plan.star = ret;
      plan.defenseChases = true;
      return plan;
    }
    scripts.set(
      ret,
      path([
        at(ret),
        { t: tLand - 1.2, u: land.u + 1.5, v: land.v },
        { t: tLand, ...land },
        ...run({ t: tLand, ...land }, target, 8, (r() - 0.5) * 12).slice(1),
      ]),
    );
    finish(ret, tLand + Math.max(0.5, dist(land, target) / 8));
    // The punting team chases, so it plays the defense's part in pursuit.
    plan.defenseChases = false;
    return plan;
  }

  if (s.kind === 'field-goal' || s.kind === 'extra-point') {
    const f = kickFormation(s, L, b);
    roles.push(...f.off, ...f.def);
    const holder = idx((x) => x.role === 'H'),
      kicker = idx((x) => x.role === 'K'),
      snapT = 0.55,
      kickT = 1.3,
      from = { u: L - 7, v: b, h: 0.3 },
      wide = s.good ? (r() - 0.5) * 3.2 : (r() < 0.5 ? -1 : 1) * (3.8 + r() * 2.5),
      cross = { u: 110, v: wide, h: s.good ? 11 + r() * 5 : 7 + r() * 6 },
      flight = 0.6 + (110 - from.u) / 26;
    plan.kicked = true;
    plan.kickAt = kickT;
    ball.push({ t0: 0, t1: snapT, from: { u: L, v: b, h: 0.3 }, to: from, apex: 0.9 });
    ball.push({ t0: snapT, t1: kickT, holder });
    ball.push({
      t0: kickT,
      t1: kickT + flight,
      from,
      to: cross,
      apex: cross.h + 3 + (110 - from.u) * 0.06,
    });
    ball.push({
      t0: kickT + flight,
      t1: kickT + flight + 0.6,
      from: cross,
      to: { u: 117, v: wide * 1.3, h: s.good ? 6 : 1 },
      apex: cross.h + 0.5,
    });
    scripts.set(holder, path([at(holder), { t: 2.4, u: L - 7, v: b }]));
    scripts.set(
      kicker,
      path([
        at(kicker),
        { t: kickT - 0.35, u: L - 9.3, v: b - 1.1 },
        { t: kickT, u: L - 7.6, v: b - 0.2 },
        { t: kickT + 0.6, u: L - 6.5, v: b },
      ]),
    );
    plan.rushTarget = holder;
    plan.dead = kickT + flight + 0.5;
    plan.star = kicker;
    plan.shed = 2.5;
    plan.defenseChases = false;
    return plan;
  }

  const f = scrimmageFormation(s, L, b);
  roles.push(...f.off, ...f.def);
  const qb = idx((x) => x.role === 'QB'),
    rb = idx((x) => x.role === 'RB'),
    shotgun = roles[qb].u <= L - 3.9,
    side = s.side || 1,
    kind =
      s.kind === 'penalty'
        ? /pass interference/i.test(s.event.text)
          ? 'incomplete'
          : 'run'
        : s.play,
    carrierPos = s.carrier ? positions[s.carrier] : undefined,
    targetPos = s.target ? positions[s.target] : undefined;
  plan.rushTarget = qb;
  // Snap: under center the quarterback has it at once; in the gun it travels back.
  const snapT = shotgun ? 0.3 : 0.1;
  ball.push({
    t0: 0,
    t1: snapT,
    from: { u: L, v: b, h: 0.25 },
    to: { u: roles[qb].u + 0.3, v: b, h: 1.1 },
    apex: 1.2,
  });
  ball.push({ t0: snapT, t1: 99, holder: qb });
  const hold = (i: number, from: number) => {
    const last = ball[ball.length - 1];
    last.t1 = from;
    ball.push({ t0: from, t1: 99, holder: i });
  };
  if (s.kind === 'penalty' && /False start/.test(s.event.text)) {
    plan.falseStart = idx((x) => x.role === 'OL') + Math.floor(r() * 5);
    const ol = plan.falseStart;
    scripts.set(ol, path([at(ol), { t: 0.4, u: roles[ol].u + 0.9, v: roles[ol].v }]));
    ball.length = 0;
    ball.push({
      t0: 0,
      t1: 99,
      from: { u: L, v: b, h: 0.15 },
      to: { u: L, v: b, h: 0.15 },
      apex: 0,
    });
    plan.dead = 0.9;
    plan.star = ol;
    plan.defenseChases = false;
    for (let i = 0; i < roles.length; i++) if (i !== ol) scripts.set(i, path([at(i)]));
    return plan;
  }
  if (kind === 'kneel' || kind === 'spike') {
    scripts.set(qb, path([at(qb), { t: 0.5, u: roles[qb].u - 0.3, v: b }]));
    plan.defenseChases = false;
    plan.star = qb;
    if (kind === 'kneel') {
      plan.kneel = { actor: qb, t: 0.6 };
      plan.dead = 1.1;
      hold(qb, snapT);
      ball[ball.length - 1] = { t0: snapT, t1: 99, holder: qb };
    } else {
      hold(qb, snapT);
      ball[ball.length - 1].t1 = 0.55;
      ball.push({
        t0: 0.55,
        t1: 0.75,
        from: { u: roles[qb].u + 0.6, v: b, h: 1.6 },
        to: { u: roles[qb].u + 1.4, v: b, h: 0 },
        apex: 1.6,
      });
      ball.push({
        t0: 0.75,
        t1: 1.3,
        from: { u: roles[qb].u + 1.4, v: b, h: 0 },
        to: { u: roles[qb].u + 2.6, v: b + 0.6, h: 0 },
        apex: 0.8,
        bounce: true,
      });
      plan.dead = 1.0;
    }
    plan.shed = 9;
    return plan;
  }
  const endP = { u: kind === 'incomplete' ? L : end, v: endV };
  let carrier = -1,
    tDead = 1;
  if (kind === 'run' || kind === 'scramble' || kind === 'sack') {
    if (kind === 'run' && carrierPos !== 'QB' && carrierPos !== 'WR' && rb >= 0) {
      // Handoff at the mesh point, then hit the hole and finish at the logged spot.
      carrier = rb;
      const mesh = { u: shotgun ? L - 4.6 : L - 3.4, v: b + side * 0.8 },
        tMesh = shotgun ? 0.55 : 0.75,
        hole = {
          u: L + 0.4,
          v: b + side * (s.family === 'gap' ? 3.2 : s.family === 'option' ? 5 : 2.2),
        },
        tHole = tMesh + Math.max(0.35, dist(mesh, hole) / 6.5);
      scripts.set(
        qb,
        path([
          at(qb),
          { t: tMesh, ...mesh, v: mesh.v - side * 0.6 },
          { t: tMesh + 1.2, u: mesh.u - 1, v: mesh.v - side * 4 },
        ]),
      );
      const marks: Key[] =
        s.end - L <= 0.5
          ? [
              at(rb),
              { t: tMesh, ...mesh },
              { t: tHole, u: Math.max(endP.u, L - 2) + 0.3, v: lerp(hole.v, endP.v, 0.5) },
              { t: tHole + 0.35, ...endP },
            ]
          : [
              at(rb),
              { t: tMesh, ...mesh },
              { t: tHole, ...hole },
              ...run(
                { t: tHole, ...hole },
                endP,
                s.end - L > 25 ? 8.4 : 7.4,
                (r() - 0.5) * 10,
              ).slice(1),
            ];
      scripts.set(rb, path(marks));
      hold(rb, tMesh);
      tDead = marks[marks.length - 1].t;
    } else if (kind === 'run' && carrierPos === 'WR') {
      const wr = idx((x) => x.role === 'WR'),
        tMesh = 0.8,
        mesh = { u: roles[qb].u + 0.2, v: b + side * 1.5 };
      carrier = wr;
      const marks = [
        at(wr),
        { t: tMesh, ...mesh },
        ...run({ t: tMesh, ...mesh }, endP, 8, (r() - 0.5) * 8).slice(1),
      ];
      scripts.set(wr, path(marks));
      scripts.set(qb, path([at(qb), { t: tMesh, u: mesh.u - 0.4, v: mesh.v - side * 0.8 }]));
      hold(wr, tMesh);
      tDead = marks[marks.length - 1].t;
    } else {
      // Designed quarterback runs, scrambles and sacks keep the ball with the passer.
      carrier = qb;
      const drop = { u: shotgun ? L - 6.5 : L - 7.5, v: b },
        tDrop = shotgun ? 0.75 : 1.1;
      if (kind === 'sack') {
        const sackAt = { u: Math.min(end, L - 1), v: b + (r() - 0.5) * 3 },
          tSack = 2.3 + r() * 0.7,
          sacker = idx((x) => x.role === 'DL') + Math.floor(r() * 2) + 1;
        scripts.set(qb, path([at(qb), { t: tDrop, ...drop }, { t: tSack, ...sackAt }]));
        tDead = tSack;
        plan.star = sacker;
        plan.tackle = { carrier: qb, down: true };
        plan.pursuit = qb;
        plan.dead = tDead;
        (plan as Plan & { sacker?: number }).sacker = sacker;
        return addFumble(s, plan, r, roles);
      }
      const keys: Key[] =
        kind === 'scramble'
          ? [
              at(qb),
              { t: tDrop, ...drop },
              { t: tDrop + 1.1, u: drop.u + 0.8, v: drop.v + side * 1.5 },
            ]
          : [at(qb), { t: 0.45, u: roles[qb].u + 0.5, v: b + side * 0.5 }];
      const from = keys[keys.length - 1],
        marks = [...keys, ...run(from, endP, 7.2, (r() - 0.5) * 8).slice(1)];
      scripts.set(qb, path(marks));
      tDead = marks[marks.length - 1].t;
    }
    finish(carrier, tDead);
    plan.pursuit = carrier;
    return addFumble(s, plan, r, roles);
  }
  // Passes: drop, read, throw to a receiver running to the catch point.
  const drop = {
      u: shotgun ? L - 6.5 : L - 7.3,
      v: s.formation.includes('boot') ? b + side * 6 : b,
    },
    tDrop = shotgun ? 0.8 : 1.1,
    screen = s.depth < 0 || s.air < 0,
    tThrow = screen ? 0.85 : clamp(1.15 + Math.max(0, s.air) * 0.055 + r() * 0.35, 1.3, 2.9);
  scripts.set(
    qb,
    path([
      at(qb),
      { t: Math.min(tDrop, tThrow - 0.1), ...drop },
      { t: tThrow + 0.6, u: drop.u + 0.8, v: drop.v },
    ]),
  );
  const wantRole =
    targetPos === 'TE' || targetPos === 'RB'
      ? targetPos
      : s.family === 'screen' && s.depth === -2
        ? 'RB'
        : 'WR';
  let target = idx((x) => x.role === wantRole && x.offense);
  if (target < 0) target = idx((x) => x.role === 'WR' || x.role === 'TE');
  if (wantRole === 'WR') {
    const wr = roles.map((x, i) => [x, i] as const).filter(([x]) => x.role === 'WR');
    if (wr.length) target = wr[Math.floor(r() * wr.length)][1];
  }
  plan.throwAt = tThrow;
  const T = roles[target],
    routeV =
      s.family === 'quick'
        ? T.v * 0.55
        : s.family === 'cross'
          ? -T.v * 0.3
          : s.family === 'screen'
            ? T.v + (T.role === 'RB' ? side * 6 : 0)
            : s.family === 'vertical'
              ? T.v * 0.8
              : T.v * 0.6,
    catchAt = {
      u: L + s.air,
      v: clamp(
        kind === 'completion' && s.air >= s.end - L - 0.5 ? lerp(routeV, endV, 0.6) : routeV,
        -SIDELINE + 2,
        SIDELINE - 2,
      ),
    },
    from = { ...drop, u: drop.u + 0.7, h: 2.1 },
    d = dist(from, catchAt),
    flight = 0.25 + d / 21,
    tCatch = tThrow + flight;
  hold(qb, snapT);
  ball[ball.length - 1].t1 = tThrow;
  ball.push({ t0: tThrow, t1: tCatch, from, to: { ...catchAt, h: 1.35 }, apex: 2.2 + d * 0.1 });
  const stem = { u: lerp(T.u, catchAt.u, screen ? 0.2 : 0.65), v: lerp(T.v, catchAt.v, 0.15) };
  const route: Key[] = [
    at(target),
    { t: tCatch * (screen ? 0.5 : 0.62), ...stem },
    { t: tCatch, ...catchAt },
  ];
  // Decoys run their own routes so the coverage has something to cover.
  for (let i = 0; i < 11; i++) {
    const x = roles[i];
    if (i === target || !['WR', 'TE'].includes(x.role)) continue;
    const depth = 6 + r() * 12,
      brk = (r() - 0.5) * 10;
    scripts.set(
      i,
      path([
        at(i),
        { t: 1.2 + depth * 0.04, u: x.u + depth, v: x.v },
        {
          t: 2.6 + depth * 0.04,
          u: x.u + depth + 3,
          v: clamp(x.v + brk, -SIDELINE + 1, SIDELINE - 1),
        },
      ]),
    );
  }
  if (rb >= 0 && target !== rb)
    scripts.set(rb, path([at(rb), { t: 0.7, u: drop.u + 1.6, v: b - side * 1.6 }]));
  const cover = nearest(roles, catchAt, (x) => !x.offense && x.role !== 'DL');
  plan.pursuit = target;
  if (kind === 'completion' || (s.kind === 'two-point' && s.good)) {
    const marks = [
      ...route,
      ...run({ t: tCatch, ...catchAt }, endP, 7.8, (r() - 0.5) * 6).slice(1),
    ];
    if (dist(catchAt, endP) < 0.6) marks.push({ t: tCatch + 0.4, u: endP.u + 0.1, v: endP.v });
    scripts.set(target, path(marks));
    hold(target, tCatch);
    finish(target, marks[marks.length - 1].t);
    return addFumble(s, plan, r, roles);
  }
  if (kind === 'interception') {
    // The defender undercuts the route and returns it toward the offense's goal.
    const keys: Key[] = [at(cover), { t: tCatch, u: catchAt.u + 0.6, v: catchAt.v }];
    const marks = [
      ...keys,
      ...run(
        { t: tCatch, u: catchAt.u + 0.6, v: catchAt.v },
        { u: end, v: endV },
        8,
        (r() - 0.5) * 10,
      ).slice(1),
    ];
    if (Math.abs(catchAt.u + 0.6 - end) < 0.8)
      marks[marks.length - 1] = { t: tCatch + 0.5, u: end, v: endV };
    scripts.set(cover, path(marks));
    scripts.set(target, path(route));
    hold(cover, tCatch);
    plan.pursuit = cover;
    plan.defenseChases = false;
    plan.star = cover;
    plan.dead = marks[marks.length - 1].t;
    if (s.touchdown) plan.celebrate = { actor: cover, t: plan.dead };
    else plan.tackle = { carrier: cover, down: true };
    return plan;
  }
  // Incomplete (and pass-interference flags): the ball arrives, is broken up and falls.
  scripts.set(target, path([...route, { t: tCatch + 0.5, u: catchAt.u + 1.5, v: catchAt.v }]));
  scripts.set(
    cover,
    path([
      at(cover),
      { t: tCatch, u: catchAt.u + 0.8, v: catchAt.v + 0.4 },
      { t: tCatch + 0.5, u: catchAt.u + 1.3, v: catchAt.v },
    ]),
  );
  ball.push({
    t0: tCatch,
    t1: tCatch + 0.45,
    from: { ...catchAt, h: 1.35 },
    to: { u: catchAt.u + 2.5, v: catchAt.v + (r() - 0.5) * 2, h: 0 },
    apex: 1.6,
  });
  ball.push({
    t0: tCatch + 0.45,
    t1: tCatch + 1.2,
    from: { u: catchAt.u + 2.5, v: catchAt.v, h: 0 },
    to: { u: catchAt.u + 4, v: catchAt.v + 1, h: 0 },
    apex: 0.6,
    bounce: true,
  });
  if (r() < 0.5) downs.push({ actor: target, t: tCatch + 0.3 });
  plan.dead = tCatch + 0.7;
  plan.star = target;
  return plan;
}

function nearest(roles: Role[], p: P, pred: (x: Role) => boolean) {
  let best = -1,
    d = Infinity;
  roles.forEach((x, i) => {
    if (!pred(x)) return;
    const k = dist(x, p);
    if (k < d) [best, d] = [i, k];
  });
  return best;
}

/** A lost fumble: the ball pops out where the carrier was hit and a defender recovers. */
function addFumble(s: Shot, plan: Plan, r: () => number, roles: Role[]) {
  if (!s.fumble || s.change === null) return plan;
  const carrier = plan.tackle?.carrier ?? plan.star,
    script = plan.scripts.get(carrier)!,
    t = plan.dead,
    hit = script(t),
    endV = s.dir * s.z1,
    loose = { u: Math.abs(s.end - s.change) > 0.6 ? s.change : s.end, v: hit.v + (r() - 0.5) * 3 },
    tRec = t + 0.7;
  const last = plan.ball[plan.ball.length - 1];
  last.t1 = t;
  plan.ball.push({
    t0: t,
    t1: tRec,
    from: { ...hit, h: 1 },
    to: { ...loose, h: 0.2 },
    apex: 1.4,
    bounce: true,
  });
  const rec = nearest(roles, loose, (x) => !x.offense && x.role !== 'DL') ?? 0;
  const keys: Key[] = [
    { t: 0, u: roles[rec].u, v: roles[rec].v },
    { t: tRec, ...loose },
  ];
  let dead = tRec + 0.3;
  if (Math.abs(s.end - loose.u) > 0.6) {
    const back = run({ t: tRec, ...loose }, { u: s.end, v: endV }, 7.8).slice(1);
    keys.push(...back);
    dead = back[back.length - 1].t;
  }
  plan.scripts.set(rec, path(keys));
  plan.ball.push({ t0: tRec, t1: 99, holder: rec });
  plan.downs.push({ actor: carrier, t: t + 0.1 });
  plan.tackle = s.touchdown || dead === tRec + 0.3 ? null : { carrier: rec, down: true };
  if (dead === tRec + 0.3) plan.downs.push({ actor: rec, t: tRec });
  plan.celebrate = s.touchdown ? { actor: rec, t: dead } : null;
  plan.dead = dead;
  plan.star = rec;
  plan.pursuit = rec;
  plan.defenseChases = false;
  return plan;
}

/** Linemen start in a three-point stance; everyone else stands ready. */
const LINEMEN = new Set(['OL', 'DL', 'TE']);
const SPEED: Record<string, number> = {
  OL: 5,
  DL: 6,
  LB: 7,
  CB: 7.6,
  S: 7.6,
  WR: 7.6,
  TE: 6.6,
  RB: 7.6,
  QB: 6.5,
  KC: 7.6,
  KR: 6.8,
  K: 5.5,
  P: 5.5,
  G: 8,
  PP: 6,
  H: 4,
  RET: 8,
};

/** Builds the per-frame motion for a shot. positions maps player ids to positions (QB, WR...). */
export function buildTrack(s: Shot, positions: Record<string, string> = {}): Track {
  const plan = choreograph(s, positions),
    roles = plan.roles;
  const post = s.touchdown ? 2.6 : plan.celebrate ? 2.2 : 1.3,
    length = plan.dead + post,
    frames = Math.ceil(length * FPS) + 1,
    n = roles.length,
    dt = 1 / FPS;
  const ballAt = (
    t: number,
    pos: (i: number, t: number) => P,
  ): P & { h: number; holder: number } => {
    const seg = plan.ball.find((x) => t >= x.t0 && t < x.t1) || plan.ball[plan.ball.length - 1];
    if ('holder' in seg) {
      const p = pos(seg.holder, t);
      return { ...p, h: 1.05, holder: seg.holder };
    }
    const k = clamp((t - seg.t0) / Math.max(0.01, seg.t1 - seg.t0), 0, 1),
      base = lerp(seg.from.h, seg.to.h, k);
    const h = seg.bounce
      ? base + Math.abs(Math.sin(k * Math.PI * 3)) * seg.apex * (1 - k)
      : base +
        4 *
          (seg.apex - Math.max(seg.from.h, seg.to.h) * 0.5) *
          k *
          (1 - k) *
          (seg.apex > 0 ? 1 : 0);
    return {
      u: lerp(seg.from.u, seg.to.u, k),
      v: lerp(seg.from.v, seg.to.v, k),
      h: Math.max(0.12, h),
      holder: -1,
    };
  };
  // Two passes: the first picks the tackler (the closest pursuer just before the whistle).
  const simulate = (meet: Meet | null) => {
    const U = Array.from({ length: n }, () => new Float32Array(frames)),
      V = Array.from({ length: n }, () => new Float32Array(frames)),
      vel = roles.map(() => ({ u: 0, v: 0 })),
      pos = roles.map((x) => ({ u: x.u, v: x.v })),
      offenseSide = (i: number) => roles[i].offense;
    const chaser = (i: number) => (plan.defenseChases ? !offenseSide(i) : offenseSide(i));
    // Blockers take the nearest opponent on the other side of the ball.
    const assign = roles.map((x, i) => {
      if (chaser(i)) return -1;
      let best = -1,
        d = Infinity;
      roles.forEach((y, j) => {
        if (!chaser(j)) return;
        const k = dist(x, y);
        if (k < d) [best, d] = [j, k];
      });
      return d < 14 ? best : -1;
    });
    const blockerOf = roles.map(() => -1);
    assign.forEach((j, i) => {
      if (j >= 0 && blockerOf[j] < 0) blockerOf[j] = i;
    });
    const sacker = (plan as Plan & { sacker?: number }).sacker ?? -1;
    for (let f = 0; f < frames; f++) {
      const t = f * dt;
      const now = (i: number) => (plan.scripts.has(i) ? plan.scripts.get(i)!(t) : pos[i]);
      const ball = ballAt(t, (i) => now(i));
      for (let i = 0; i < n; i++) {
        if (plan.scripts.has(i)) {
          const p = plan.scripts.get(i)!(t);
          vel[i] = f ? { u: (p.u - pos[i].u) / dt, v: (p.v - pos[i].v) / dt } : { u: 0, v: 0 };
          pos[i] = p;
          continue;
        }
        const x = roles[i],
          live = t > 0.05 && t < plan.dead,
          star = plan.pursuit >= 0 ? now(plan.pursuit) : ball;
        let goal: P = pos[i],
          speed = SPEED[x.role] || 6.5;
        if (live && f > 0) {
          if (chaser(i)) {
            const react = x.role === 'DL' ? 0.1 : x.role === 'LB' ? 0.35 : 0.5;
            const inAir = ball.holder < 0 && plan.throwAt !== null && t > plan.throwAt;
            const thrown = plan.throwAt !== null && t < plan.throwAt;
            if (t < react) goal = pos[i];
            else if (
              x.role === 'DL' &&
              plan.rushTarget >= 0 &&
              (thrown || (plan.kickAt !== null && !plan.defenseChases))
            )
              goal = now(plan.rushTarget);
            else if (thrown && (x.role === 'CB' || x.role === 'S')) {
              const m = nearest(
                roles,
                pos[i],
                (y) => y.offense && (y.role === 'WR' || y.role === 'TE'),
              );
              const p = m >= 0 ? now(m) : pos[i];
              goal = { u: p.u + 2, v: p.v };
            } else if (thrown && x.role === 'LB') goal = { u: x.u + 3, v: x.v };
            else if (inAir) {
              const seg = plan.ball.find((b) => t >= b.t0 && t < b.t1);
              goal = seg && 'to' in seg ? seg.to : star;
            } else {
              const sv =
                plan.pursuit >= 0 && plan.scripts.has(plan.pursuit)
                  ? plan.scripts.get(plan.pursuit)!(t + 0.4)
                  : star;
              goal = sv;
            }
            const blocker = blockerOf[i];
            if (blocker >= 0 && t < plan.shed && i !== sacker && dist(pos[i], pos[blocker]) < 1.4)
              speed = x.role === 'DL' ? 1.1 : 2;
            if (i === sacker) speed = 7;
          } else {
            const j = assign[i];
            if (j >= 0) {
              const p = pos[j],
                toward = plan.pursuit >= 0 ? now(plan.pursuit) : ball,
                d = Math.max(0.1, dist(p, toward));
              goal = {
                u: p.u + ((toward.u - p.u) / d) * 0.9,
                v: p.v + ((toward.v - p.v) / d) * 0.9,
              };
              speed = x.role === 'OL' ? 4.5 : speed * 0.9;
            } else if (plan.pursuit >= 0) {
              const p = now(plan.pursuit);
              goal = { u: p.u - 3, v: p.v + (x.v > p.v ? 3 : -3) };
              speed *= 0.7;
            }
          }
        } else if (
          t >= plan.dead &&
          plan.celebrate &&
          roles[i].team === roles[plan.celebrate.actor].team
        ) {
          const p = now(plan.celebrate.actor);
          if (dist(p, pos[i]) < 18) goal = { u: p.u - 1.5 + (i % 3), v: p.v + ((i % 5) - 2) * 0.9 };
          speed = 5;
        }
        const du = goal.u - pos[i].u,
          dv = goal.v - pos[i].v,
          d = Math.hypot(du, dv),
          want = d > 0.05 ? Math.min(speed, d * 2.5) : 0,
          k = Math.min(1, dt * (t >= plan.dead ? 2.5 : 5));
        vel[i].u += ((d ? (du / d) * want : 0) - vel[i].u) * k;
        vel[i].v += ((d ? (dv / d) * want : 0) - vel[i].v) * k;
        pos[i] = { u: pos[i].u + vel[i].u * dt, v: pos[i].v + vel[i].v * dt };
        if (meet && i === meet.target) {
          const tw = 0.7,
            T = meet.t;
          if (t > T - tw) {
            const goalP = plan.scripts.get(plan.tackle!.carrier)!(Math.min(t, T)),
              off = meet.offset || { u: 0.6, v: 0 },
              a = smooth(clamp((t - (T - tw)) / tw, 0, 1));
            pos[i] = {
              u: lerp(pos[i].u, goalP.u + off.u, a),
              v: lerp(pos[i].v, goalP.v + off.v, a),
            };
            if (t >= T) vel[i] = { u: 0, v: 0 };
          }
        }
      }
      // Keep steered players from walking through one another.
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const a = pos[i],
            c = pos[j],
            du = c.u - a.u,
            dv = c.v - a.v,
            d = Math.hypot(du, dv);
          if (d > 0.8 || d < 1e-6) continue;
          if (meet && (i === meet.target || j === meet.target) && t > meet.t - 0.8) continue;
          const push = (0.8 - d) / 2,
            si = plan.scripts.has(i),
            sj = plan.scripts.has(j);
          if (si && sj) continue;
          const wi = si ? 0 : sj ? 2 : 1,
            wj = sj ? 0 : si ? 2 : 1;
          pos[i] = { u: a.u - (du / d) * push * wi, v: a.v - (dv / d) * push * wi };
          pos[j] = { u: c.u + (du / d) * push * wj, v: c.v + (dv / d) * push * wj };
        }
      for (let i = 0; i < n; i++) {
        U[i][f] = clamp(pos[i].u, -14, 114);
        V[i][f] = clamp(pos[i].v, -SIDELINE - 6, SIDELINE + 6);
      }
    }
    return { U, V };
  };
  let motion = simulate(null),
    tackler = -1,
    meet: Meet | null = null;
  if (plan.tackle) {
    const f = Math.max(0, Math.round((plan.dead - 0.6) * FPS)),
      c = plan.scripts.get(plan.tackle.carrier)!(plan.dead);
    let d = Infinity;
    for (let i = 0; i < n; i++) {
      if (plan.scripts.has(i) || roles[i].offense === roles[plan.tackle.carrier].offense) continue;
      const k = Math.hypot(motion.U[i][f] - c.u, motion.V[i][f] - c.v);
      if (k < d) [tackler, d] = [i, k];
    }
    const sacker = (plan as Plan & { sacker?: number }).sacker;
    if (sacker !== undefined) tackler = sacker;
    if (tackler >= 0) {
      const from = { u: motion.U[tackler][f], v: motion.V[tackler][f] },
        dd = Math.max(0.1, dist(from, c));
      meet = {
        t: plan.dead,
        target: tackler,
        down: plan.tackle.down,
        offset: { u: ((from.u - c.u) / dd) * 0.65, v: ((from.v - c.v) / dd) * 0.65 },
      };
      motion = simulate(meet);
    }
  }
  // Ball, facing and poses.
  const actors: Actor[] = roles.map((x) => ({
    team: x.team,
    offense: x.offense,
    role: x.role,
    x: new Float32Array(frames),
    z: new Float32Array(frames),
    yaw: new Float32Array(frames),
    pose: new Uint8Array(frames),
  }));
  const bx = new Float32Array(frames),
    by = new Float32Array(frames),
    bz = new Float32Array(frames),
    holder = new Int8Array(frames);
  const D = s.dir,
    toX = (u: number) => D * (u - 50),
    toZ = (v: number) => D * v;
  const scrimmageSet = s.kind === 'scrimmage' || s.kind === 'penalty' || s.kind === 'two-point';
  for (let f = 0; f < frames; f++) {
    const t = f * dt,
      ball = ballAt(t, (i, tt) => {
        const k = Math.min(frames - 1, Math.round(tt * FPS));
        return { u: motion.U[i][k], v: motion.V[i][k] };
      });
    holder[f] = ball.holder;
    for (let i = 0; i < n; i++) {
      const a = actors[i];
      a.x[f] = toX(motion.U[i][f]);
      a.z[f] = toZ(motion.V[i][f]);
      let pose: Pose = 1;
      if (f === 0 && scrimmageSet && LINEMEN.has(roles[i].role)) pose = 0;
      if (
        plan.falseStart >= 0 &&
        i !== plan.falseStart &&
        t < plan.dead &&
        LINEMEN.has(roles[i].role)
      )
        pose = 0;
      if (
        plan.tackle &&
        t >= plan.dead &&
        plan.tackle.down &&
        (i === plan.tackle.carrier || (meet && i === meet.target))
      )
        pose = 2;
      for (const d of plan.downs) if (d.actor === i && t >= d.t) pose = 2;
      if (plan.kneel && plan.kneel.actor === i && t >= plan.kneel.t) pose = 4;
      if (plan.celebrate && plan.celebrate.actor === i && t >= plan.celebrate.t) pose = 3;
      a.pose[f] = pose;
    }
    let h = ball.h;
    if (ball.holder >= 0) {
      const p = actors[ball.holder].pose[f];
      h = p === 2 ? 0.35 : p === 4 ? 0.7 : 1.05;
    }
    bx[f] = toX(ball.u);
    by[f] = h;
    bz[f] = toZ(ball.v);
  }
  // Facing: along the direction of travel, otherwise toward the ball.
  for (let i = 0; i < n; i++) {
    const a = actors[i];
    let yaw = roles[i].offense ? Math.atan2(D, 0) : Math.atan2(-D, 0);
    if (s.kind === 'kickoff' || s.kind === 'onside')
      yaw = roles[i].offense ? Math.atan2(D, 0) : Math.atan2(-D, 0);
    for (let f = 0; f < frames; f++) {
      const g = Math.min(frames - 1, f + 2),
        h = Math.max(0, f - 2),
        dx = a.x[g] - a.x[h],
        dz = a.z[g] - a.z[h],
        sp = Math.hypot(dx, dz) / ((g - h) * dt || 1);
      let want = yaw;
      if (sp > 0.8) want = Math.atan2(dx, dz);
      else if (f > 0 && a.pose[f] !== 2) {
        const tx = bx[f] - a.x[f],
          tz = bz[f] - a.z[f];
        if (Math.hypot(tx, tz) > 1.5 && f * dt > 0.3) want = Math.atan2(tx, tz);
      }
      let delta = want - yaw;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      yaw += delta * (f === 0 ? 1 : 0.25);
      a.yaw[f] = yaw;
    }
  }
  return {
    frames,
    dead: plan.dead,
    length,
    throwAt: plan.throwAt,
    kickAt: plan.kickAt,
    kicked: plan.kicked,
    actors,
    ball: { x: bx, y: by, z: bz },
    holder,
    star: plan.star,
  };
}
