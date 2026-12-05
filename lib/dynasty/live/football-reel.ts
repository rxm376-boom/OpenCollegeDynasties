// Every frame of the snap being played, kept for the moment's slow motion (football-runtime.ts),
// packed small. A frame as the engine hands it out is some fifty objects (each man, his blend,
// his spot a second ahead, the ball); a whole snap of them kept alive tick after tick is what
// the young heap has to copy on every collection, and those copies are the long pauses in the
// game's worst frames. Here a frame's numbers go into one growing run of doubles and its
// strings and lists into one small list a frame, so keeping a snap costs the collector one
// object a tick; a frame is built back only when the slow motion draws it.
import type { Frame, OfficialFrame, PlayerFrame } from './football';

/** Minimal motion sample used to find a shoe's landing in the recorded frames. */
export type FootballFootFrame = Pick<
  PlayerFrame,
  | 'id'
  | 'move'
  | 'instance'
  | 'since'
  | 'dir'
  | 'cursor'
  | 'x'
  | 'y'
  | 'z'
  | 'facing'
  | 'vx'
  | 'vz'
  | 'throwFootwork'
  | 'underCenterSnap'
> & {
  blend?: PlayerFrame['blend'];
  partner?: number;
  stance?: 'stance-three' | 'stance-receiver';
};

export type FootballOfficialHistory = (tick: number, index: number) => OfficialFrame | undefined;
export type FootballGripFrame = Pick<
  Frame['ball'],
  'x' | 'y' | 'z' | 'holder' | 'anchor' | 'segment'
>;
export type FootballGripHistory = (tick: number) => FootballGripFrame | undefined;

export function footballStance(
  kind: Frame['kind'] | undefined,
  eligible: Frame['eligible'] | undefined,
  holder: number,
  anchor: string | null,
  slot: number,
): FootballFootFrame['stance'] {
  if (holder === slot && anchor === 'snap-ground') return 'stance-three';
  if ((kind === 'scrimmage' || kind === 'two-point') && eligible?.includes(slot))
    return 'stance-receiver';
}

/** The numbers of a frame before its players: tick, clock, attack, scrimmage, toGain,
 *  playClock, poss, ready, carrier, target, scramble, key; then the ball's x, y, z, vx, vy, vz,
 *  holder, controller, segment, landX, landZ (NaN when it has none), spin start; then the player count. */
const HEAD = 25;
/** A player's numbers: slot, number, x, z, y, facing, vx, vz, since, cursor, instance, dir,
 *  partner, ball, controlled, down and motion flags, blend (1 with one), its cursor, start, ticks, dir, instance
 *  and velocity (forward, right), and his spot a second ahead. */
const MAN = 26;
const DOWN_BIT = 1;
const THROW_SHIFT = 1;
const THROW_MASK = 7;
const SNAP_SHIFT = 4;
const SNAP_DIRECT = 2;
const SNAP_AIRBORNE = 1;
/** After the players, the officials' count, then each one's numbers: x, z, facing, vx, vz,
 *  since, cursor, instance, dir, aim (NaN with none), blend (1 with one), its cursor, start,
 *  ticks, dir, instance and velocity (forward, right); his move and his blend's move go with the
 *  strings after the players'. */
const OFFICIAL = 18;
/** A frame's strings and lists before its players' (phase, kind, read, the ball's anchor and
 *  state, eligible, paths, kick, spin mode); then each player's id, move and blend's move. */
const REFS = 10;
/** How many built-back frames are kept at once: the slow motion draws two a tick and looks at
 *  the last one for its shot. */
const BUILT = 4;

export class FootballReel {
  private nums = new Float64Array(HEAD * 600 + MAN * 22 * 600);
  private used = 0;
  private starts: number[] = [];
  private refs: unknown[][] = [];
  private built = new Map<number, Frame>();

  /** How many frames are kept. */
  get length() {
    return this.starts.length;
  }

  /** Starts over with this frame as the first. */
  reset(f?: Frame) {
    this.used = 0;
    this.starts.length = 0;
    this.refs.length = 0;
    this.built.clear();
    if (f) this.push(f);
  }

  /** Keeps every frame before this tick (frames come in tick order) and drops the rest. */
  keepBefore(tick: number) {
    let n = this.starts.length;
    while (n > 0 && this.nums[this.starts[n - 1]] >= tick) n--;
    if (n === this.starts.length) return;
    this.used = n ? this.starts[n] : 0;
    this.starts.length = n;
    this.refs.length = n;
    this.built.clear();
  }

  push(f: Frame) {
    const n = f.players.length,
      crew = f.officials.length,
      need = this.used + HEAD + n * MAN + 1 + crew * OFFICIAL;
    if (need > this.nums.length) {
      const grown = new Float64Array(Math.max(need, this.nums.length * 2));
      grown.set(this.nums.subarray(0, this.used));
      this.nums = grown;
    }
    const a = this.nums,
      b = f.ball,
      r: unknown[] = [
        f.phase,
        f.kind,
        f.read,
        b.anchor,
        b.state,
        f.eligible,
        f.paths,
        f.kick,
        b.spin?.mode,
        f.grapple,
      ];
    let o = this.used;
    this.starts.push(o);
    a[o++] = f.tick;
    a[o++] = f.clock;
    a[o++] = f.attack;
    a[o++] = f.scrimmage;
    a[o++] = f.toGain;
    a[o++] = f.playClock;
    a[o++] = f.poss;
    a[o++] = f.ready ? 1 : 0;
    a[o++] = f.carrier;
    a[o++] = f.target;
    a[o++] = f.scramble ? 1 : 0;
    a[o++] = f.key;
    a[o++] = b.x;
    a[o++] = b.y;
    a[o++] = b.z;
    a[o++] = b.vx;
    a[o++] = b.vy;
    a[o++] = b.vz;
    a[o++] = b.holder;
    a[o++] = b.controller;
    a[o++] = b.segment;
    a[o++] = b.landX ?? NaN;
    a[o++] = b.landZ ?? NaN;
    a[o++] = b.spin?.since ?? -1;
    a[o++] = n;
    for (let i = 0; i < n; i++) {
      const p = f.players[i],
        l = p.blend,
        ahead = f.ahead[i];
      a[o++] = p.slot;
      a[o++] = p.number;
      a[o++] = p.x;
      a[o++] = p.z;
      a[o++] = p.y;
      a[o++] = p.facing;
      a[o++] = p.vx;
      a[o++] = p.vz;
      a[o++] = p.since;
      a[o++] = p.cursor;
      a[o++] = p.instance;
      a[o++] = p.dir;
      a[o++] = p.partner;
      a[o++] = p.ball ? 1 : 0;
      a[o++] = p.controlled ? 1 : 0;
      const snap =
        p.underCenterSnap === undefined ? 0 : p.underCenterSnap ? SNAP_DIRECT : SNAP_AIRBORNE;
      a[o++] =
        (p.down ? DOWN_BIT : 0) |
        (((p.throwFootwork ?? -1) + 1) << THROW_SHIFT) |
        (snap << SNAP_SHIFT);
      a[o++] = l ? 1 : 0;
      a[o++] = l ? l.cursor : 0;
      a[o++] = l ? l.start : 0;
      a[o++] = l ? l.ticks : 0;
      a[o++] = l ? l.dir : 0;
      a[o++] = l ? l.instance : 0;
      a[o++] = l ? l.vel[0] : 0;
      a[o++] = l ? l.vel[1] : 0;
      a[o++] = ahead ? ahead[0] : NaN;
      a[o++] = ahead ? ahead[1] : NaN;
      r.push(p.id, p.move, l ? l.from : null);
    }
    a[o++] = crew;
    for (const m of f.officials) {
      a[o++] = m.x;
      a[o++] = m.z;
      a[o++] = m.facing;
      a[o++] = m.vx;
      a[o++] = m.vz;
      a[o++] = m.since;
      a[o++] = m.cursor;
      a[o++] = m.instance;
      a[o++] = m.dir;
      a[o++] = m.aim ?? NaN;
      const l = m.blend;
      a[o++] = l ? 1 : 0;
      a[o++] = l ? l.cursor : 0;
      a[o++] = l ? l.start : 0;
      a[o++] = l ? l.ticks : 0;
      a[o++] = l ? l.dir : 0;
      a[o++] = l ? l.instance : 0;
      a[o++] = l ? l.vel[0] : 0;
      a[o++] = l ? l.vel[1] : 0;
      r.push(m.move, l ? l.from : null);
    }
    this.used = o;
    this.refs.push(r);
  }

  /** Read a footwork sample directly from the tape without building the other actors. */
  readonly footFrame = (tick: number, slot: number): FootballFootFrame | undefined => {
    const a = this.nums;
    const first = this.starts[0];
    const row = tick - a[first];
    const start = this.starts[row];
    if (start === undefined || a[start] !== tick || slot < 0 || slot >= a[start + HEAD - 1]) return;
    const number = start + HEAD + slot * MAN;
    const ref = REFS + slot * 3;
    const names = this.refs[row];
    const move = names[ref + 1] as PlayerFrame['move'];
    const motion = a[number + 15];
    const footwork = ((motion >> THROW_SHIFT) & THROW_MASK) - 1;
    const snap = motion >> SNAP_SHIFT;
    return {
      id: names[ref] as PlayerFrame['id'],
      move,
      x: a[number + 2],
      z: a[number + 3],
      y: a[number + 4],
      facing: a[number + 5],
      vx: a[number + 6],
      vz: a[number + 7],
      since: a[number + 8],
      cursor: a[number + 9],
      instance: a[number + 10],
      dir: a[number + 11] as PlayerFrame['dir'],
      ...(footwork >= 0 && { throwFootwork: footwork as PlayerFrame['throwFootwork'] }),
      ...(snap > 0 && { underCenterSnap: snap === SNAP_DIRECT }),
      partner: a[number + 12],
      blend: this.readBlend<PlayerFrame['move']>(number + 16, names[ref + 2]),
      stance:
        move === 'stance-two'
          ? footballStance(
              names[1] as Frame['kind'],
              names[5] as Frame['eligible'],
              a[start + 18],
              names[3] as Frame['ball']['anchor'],
              slot,
            )
          : undefined,
    };
  };

  /** Reads a single official's gesture and interrupted blend from the packed tape. */
  readonly officialFrame: FootballOfficialHistory = (tick, index) => {
    const a = this.nums;
    const row = tick - a[this.starts[0]];
    const start = this.starts[row];
    if (start === undefined || a[start] !== tick || index < 0) return;
    const players = a[start + HEAD - 1];
    const crew = start + HEAD + players * MAN;
    if (index >= a[crew]) return;
    const number = crew + 1 + index * OFFICIAL;
    const ref = REFS + players * 3 + index * 2;
    const names = this.refs[row];
    return {
      x: a[number],
      z: a[number + 1],
      facing: a[number + 2],
      vx: a[number + 3],
      vz: a[number + 4],
      since: a[number + 5],
      cursor: a[number + 6],
      instance: a[number + 7],
      dir: a[number + 8] as OfficialFrame['dir'],
      aim: Number.isNaN(a[number + 9]) ? null : a[number + 9],
      move: names[ref] as OfficialFrame['move'],
      blend: this.readBlend<OfficialFrame['move']>(number + 10, names[ref + 1]),
    };
  };

  readonly gripFrame: FootballGripHistory = (tick) => {
    const a = this.nums;
    const row = tick - a[this.starts[0]];
    const start = this.starts[row];
    if (start === undefined || a[start] !== tick) return;
    return {
      x: a[start + 12],
      y: a[start + 13],
      z: a[start + 14],
      holder: a[start + 18],
      anchor: this.refs[row][3] as Frame['ball']['anchor'],
      segment: a[start + 20],
    };
  };

  private readBlend<M extends string>(number: number, from: unknown) {
    const a = this.nums;
    return a[number]
      ? {
          from: from as M,
          cursor: a[number + 1],
          start: a[number + 2],
          ticks: a[number + 3],
          dir: a[number + 4] as PlayerFrame['dir'],
          instance: a[number + 5],
          vel: [a[number + 6], a[number + 7]] as [number, number],
        }
      : null;
  }

  /** Every frame kept, built back, in order: what a replay of the snap plays. */
  all(): Frame[] {
    const out: Frame[] = [];
    for (let k = 0; k < this.starts.length; k++) out.push(this.at(k));
    return out;
  }

  /** The frame kept at this place, built back as the engine handed it out. */
  at(k: number): Frame {
    const had = this.built.get(k);
    if (had) return had;
    const a = this.nums,
      r = this.refs[k];
    let o = this.starts[k];
    const tick = a[o++],
      clock = a[o++],
      attack = a[o++] as 1 | -1,
      scrimmage = a[o++],
      toGain = a[o++],
      playClock = a[o++],
      poss = a[o++] as 0 | 1,
      ready = a[o++] === 1,
      carrier = a[o++],
      target = a[o++],
      scramble = a[o++] === 1,
      key = a[o++],
      ball: Frame['ball'] = {
        x: a[o++],
        y: a[o++],
        z: a[o++],
        vx: a[o++],
        vy: a[o++],
        vz: a[o++],
        holder: a[o++],
        controller: a[o++],
        anchor: r[3] as Frame['ball']['anchor'],
        segment: a[o++],
        state: r[4] as Frame['ball']['state'],
      },
      landX = a[o++],
      landZ = a[o++],
      spinSince = a[o++],
      n = a[o++],
      players: PlayerFrame[] = [],
      ahead: [number, number][] = [];
    if (!Number.isNaN(landX)) {
      ball.landX = landX;
      ball.landZ = landZ;
    }
    const mode = r[8] as NonNullable<Frame['ball']['spin']>['mode'] | undefined;
    if (mode) ball.spin = { mode, since: spinSince };
    for (let i = 0; i < n; i++) {
      const id = r[REFS + i * 3] as string,
        move = r[REFS + i * 3 + 1] as PlayerFrame['move'],
        from = r[REFS + i * 3 + 2] as PlayerFrame['move'] | null,
        p: PlayerFrame = {
          id,
          slot: a[o++],
          number: a[o++],
          x: a[o++],
          z: a[o++],
          y: a[o++],
          facing: a[o++],
          vx: a[o++],
          vz: a[o++],
          move,
          since: a[o++],
          cursor: a[o++],
          instance: a[o++],
          blend: null,
          dir: a[o++] as -1 | 0 | 1,
          partner: a[o++],
          ball: a[o++] === 1,
          controlled: a[o++] === 1,
          down: false,
        };
      const motion = a[o++],
        footwork = ((motion >> THROW_SHIFT) & THROW_MASK) - 1,
        snap = motion >> SNAP_SHIFT,
        blended = a[o++] === 1,
        cursor = a[o++],
        start = a[o++],
        ticks = a[o++],
        dir = a[o++] as -1 | 0 | 1,
        instance = a[o++],
        vel: [number, number] = [a[o++], a[o++]];
      p.down = (motion & DOWN_BIT) !== 0;
      if (footwork >= 0) p.throwFootwork = footwork as PlayerFrame['throwFootwork'];
      if (snap > 0) p.underCenterSnap = snap === SNAP_DIRECT;
      if (blended && from !== null) p.blend = { from, cursor, start, ticks, dir, instance, vel };
      players.push(p);
      ahead.push([a[o++], a[o++]]);
    }
    const crew = a[o++],
      officials: OfficialFrame[] = [];
    for (let i = 0; i < crew; i++) {
      const m: OfficialFrame = {
          x: a[o++],
          z: a[o++],
          facing: a[o++],
          vx: a[o++],
          vz: a[o++],
          since: a[o++],
          cursor: a[o++],
          instance: a[o++],
          dir: a[o++] as -1 | 0 | 1,
          aim: null,
          blend: null,
          move: r[REFS + n * 3 + i * 2] as OfficialFrame['move'],
        },
        aim = a[o++],
        blended = a[o++] === 1,
        cursor = a[o++],
        start = a[o++],
        ticks = a[o++],
        dir = a[o++] as -1 | 0 | 1,
        instance = a[o++],
        vel: [number, number] = [a[o++], a[o++]],
        from = r[REFS + n * 3 + i * 2 + 1] as OfficialFrame['move'] | null;
      if (!Number.isNaN(aim)) m.aim = aim;
      if (blended && from !== null) m.blend = { from, cursor, start, ticks, dir, instance, vel };
      officials.push(m);
    }
    const f: Frame = {
      tick,
      clock,
      players,
      ball,
      phase: r[0] as Frame['phase'],
      attack,
      scrimmage,
      toGain,
      playClock,
      kind: r[1] as Frame['kind'],
      poss,
      eligible: r[5] as Frame['eligible'],
      ready,
      paths: r[6] as Frame['paths'],
      kick: r[7] as Frame['kick'],
      read: r[2] as Frame['read'],
      carrier,
      ...(r[9] ? { grapple: r[9] as Frame['grapple'] } : {}),
      target,
      ahead,
      scramble,
      key,
      officials,
    };
    if (this.built.size >= BUILT) this.built.delete(this.built.keys().next().value!);
    this.built.set(k, f);
    return f;
  }
}
