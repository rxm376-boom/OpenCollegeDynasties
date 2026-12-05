// Basketball's controls on the screen: a device snapshot (pad-input.ts) turned into the engine's
// input each tick (core.ts Input). The same physical control means one thing on offense and its
// partner on defense, so the hands never move: Pass and Switch, Shoot and Steal, Lob and Jump,
// Bounce and Charge, Screen and Double. The stick and the move direction are turned into court
// terms by the camera's locked heading. The D-pad opens the call menus.
import type { Input } from './core';
import * as H from './hoops';
import { DEFENSES, INBOUNDS, SETS, inboundsFor } from './hoops-plays';
import {
  Gestures,
  Latch,
  TEAMMATE_KEYS,
  glyph,
  keyName,
  type Device,
  type Gesture,
  type KeyMap,
  type Slot,
  type Snapshot,
} from './pad-input';
import { StickAngle, toField } from './view-camera';

const B = H.HOOPS_BUTTON;
const OFFENSE: Partial<Record<Slot, number>> = {
  south: B.pass,
  west: B.shoot,
  // lob with the ball; without it, go up for the rebound
  north: B.lob | B.jump,
  east: B.bounce,
  rb: B.screen,
  lt: B.stance,
  rt: B.sprint,
  view: B.timeout,
};
const DEFENSE: Partial<Record<Slot, number>> = {
  south: B.switch,
  west: B.steal,
  north: B.jump,
  east: B.charge,
  rb: B.double,
  lt: B.stance,
  rt: B.sprint,
  rsClick: B.foul,
  view: B.timeout,
};
const GESTURE_BIT: Record<Gesture, number> = {
  crossover: B.crossover,
  'between-legs': B.betweenLegs,
  'behind-back': B.behindBack,
  hesitation: B.hesitation,
  spin: B.spinMove,
  'step-back': B.stepBack,
  'size-up': B.sizeUp,
};
/** In icon mode the face buttons name teammates 1 to 4. */
const ICON: Slot[] = ['south', 'east', 'west', 'north'];
const TARGET = [B.target1, B.target2, B.target3, B.target4];
export function teammateLabels(device: Device, keys: KeyMap) {
  if (device === 'touch') return [];
  if (device === 'keyboard')
    return TEAMMATE_KEYS.map((k) => (keys[k][0] ? keyName(keys[k][0]) : ''));
  return ICON.map((slot) => glyph(device, slot, keys));
}
/** The menu's choices on the face buttons, in order. */
const PICK: Slot[] = ['south', 'east', 'west', 'north', 'rb'];

export type MenuKind = 'set' | 'pace' | 'go-to' | 'defense' | 'coverage' | 'pressure' | 'subs';
export type Menu = {
  kind: MenuKind;
  options: { call: string; label: string }[];
  page: number;
  /** Seconds it stays open untouched. */
  left: number;
};
export const MENU_NAMES: Record<MenuKind, string> = {
  set: 'Set',
  pace: 'Pace',
  'go-to': 'Go-To',
  defense: 'Defense',
  coverage: 'Coverage',
  pressure: 'Pressure',
  subs: 'Subs',
};
export const PACE_NAMES = { push: 'Push', normal: 'Normal', milk: 'Milk' } as const;
export const COVERAGE_NAMES = {
  switch: 'Switch',
  hedge: 'Hedge',
  drop: 'Drop',
  over: 'Over',
  under: 'Under',
  ice: 'Ice',
  trap: 'Trap',
} as const;
export const PRESSURE_NAMES = { pack: 'Back Off', standard: 'Normal', deny: 'Deny' } as const;
/** The defenses a menu offers besides the staff's own: man, a zone and a press. */
const DEFENSE_MENU = ['man-over', 'man-switch', 'zone-23', 'press-1211', 'pack-line'];

export class HoopsControls {
  private latch = new Latch();
  private gestures = new Gestures();
  private angle = new StickAngle();
  private yaw = 0;
  menu: Menu | null = null;
  /** A call picked from a menu, sent with the next tick. */
  private call = '';
  /** The keyboard's finish: the stick when shoot went down, and a direction pressed after. */
  private finish: { from: [number, number]; left: number; dir: [number, number] | null } | null =
    null;
  /** A step back in the post becomes the fadeaway's direction for a moment. */
  private postAway = 0;
  /** The screen asked for the subs strip. */
  wantsSubs = false;
  /** Buttons a menu or icon mode used: they mean nothing on the floor until let go, so picking
   *  an option with Shoot's button never shoots once the menu closes. */
  private eaten = new Set<Slot>();

  constructor(
    readonly side: string,
    /** Slots 0–4 are home. */
    readonly home: boolean,
  ) {}

  /** The person's player in a frame, or -1. */
  me(f: H.HoopsFrame) {
    const p = f.players.find((x) => x.controlled && x.slot < 5 === this.home);
    return p ? p.slot : -1;
  }
  /** Whether the person's team has the ball, or is putting it in play: in control of it as the
   *  engine reads control (held, or on a pass between teammates, so a button held through his
   *  own pass keeps its meaning), or throwing it in. */
  offense(f: H.HoopsFrame) {
    if (f.control) return f.control === this.side;
    if (f.inbound) return f.inbound.by < 5 === this.home;
    return f.possession === this.side;
  }
  /** The teammates named by the target buttons, excluding the player acting on the ball. */
  targets(f: H.HoopsFrame) {
    const me = f.inbound && this.offense(f) ? f.inbound.by : this.me(f);
    if (me < 0) return [];
    return f.players.filter((p) => p.slot < 5 === this.home && p.slot !== me).map((p) => p.slot);
  }

  /**
   * Every drawn frame: latch presses, read the second stick's gestures and the keyboard's
   * finish direction, run the call menus. `yaw` is the camera's heading now.
   */
  frame(s: Snapshot, f: H.HoopsFrame, yaw: number, dt: number) {
    const pushed = Math.hypot(...s.stick) > 0.2;
    this.yaw = this.angle.update(yaw, pushed, dt);
    const me = this.me(f),
      p = me >= 0 ? f.players[me] : null,
      offense = this.offense(f);
    // the second stick's moves, read against the rim in screen terms
    if (p && offense && s.device !== 'keyboard' && s.device !== 'touch') {
      const a = f.attack[this.side] ?? 1,
        [fx, fz] = [a * H.HOOP_X - p.x, -p.z],
        forward = this.toScreen(fx, fz),
        moving = Math.hypot(p.vx, p.vz) > 3;
      const g = this.gestures.read(s.aim, Math.atan2(forward[1], forward[0]), moving, dt);
      if (g) s = { ...s, gesture: g };
    }
    // the keyboard's finish: a direction key pressed after shoot
    if (s.device === 'keyboard') {
      const shoot = s.held.has('west');
      if (shoot && !this.finish) this.finish = { from: s.stick, left: 0.2, dir: null };
      if (this.finish) {
        this.finish.left -= dt;
        const [x, y] = s.stick,
          [ox, oy] = this.finish.from;
        if ((x || y) && (Math.abs(x - ox) > 0.3 || Math.abs(y - oy) > 0.3))
          this.finish.dir = [x, y];
        if (this.finish.left <= 0 && !shoot) this.finish = null;
      }
    }
    for (const k of this.eaten) if (!s.held.has(k)) this.eaten.delete(k);
    this.menus(s, f, dt);
    // a menu's face buttons pick its options, never reach the floor
    if (this.menu) for (const k of PICK) if (s.held.has(k)) this.eaten.add(k);
    this.latch.see(s);
  }

  /** The input for the next engine tick. */
  input(s: Snapshot, f: H.HoopsFrame, tick: number): Input {
    const got = this.latch.take(s),
      offense = this.offense(f),
      map = offense ? OFFENSE : DEFENSE,
      me = this.me(f),
      p = me >= 0 ? f.players[me] : null;
    let held = 0,
      pick = -1;
    const icon = got.held.has('lb');
    // icon mode, a number key or a tap: pass to him, or on defense take him
    const targets = this.targets(f);
    let target = got.target ?? -1;
    if (icon)
      for (let i = 0; i < 4; i++)
        if (got.held.has(ICON[i]) && !this.eaten.has(ICON[i])) {
          target = i;
          this.eaten.add(ICON[i]);
        }
    for (const k of got.held) {
      if (this.eaten.has(k) || (icon && ICON.includes(k))) continue;
      held |= map[k] ?? 0;
    }
    if (got.tapped) {
      const i = targets.indexOf(got.tapped.slot);
      if (i >= 0 && offense) {
        target = i;
        if (got.tapped.long) held |= B.sprint;
      } else if (!offense && got.tapped.slot < 5 === this.home) pick = got.tapped.slot;
    }
    if (target >= 0 && target < targets.length) {
      if (offense) held |= TARGET[target];
      else pick = targets[target];
    }
    // the phone's stick past 90% is a sprint
    if (s.device === 'touch' && Math.hypot(...s.stick) > 0.9) held |= B.sprint;
    if (!offense && (s.handsUp || s.aim[1] > 0.6)) held |= B.handsUp;
    // a move from the second stick, a key or a swipe
    let mx = 0,
      mz = 0;
    if (offense && got.gesture) {
      if (got.gesture === 'step-back' && p?.move === 'post-up') this.postAway = 12;
      else held |= GESTURE_BIT[got.gesture];
    }
    if (offense && p) {
      const dir =
        s.device === 'keyboard'
          ? (this.finish?.dir ?? got.gestureDir ?? s.moveDir)
          : (got.gestureDir ?? (Math.hypot(...s.aim) > 0.5 ? s.aim : s.moveDir));
      if (dir) [mx, mz] = toField(dir[0], dir[1], this.yaw);
      if (this.postAway > 0) {
        this.postAway--;
        const a = f.attack[this.side] ?? 1,
          ax = p.x - a * H.HOOP_X,
          az = p.z,
          l = Math.hypot(ax, az) || 1;
        mx = Math.round((ax / l) * 100);
        mz = Math.round((az / l) * 100);
      }
    }
    const [sx, sz] = toField(s.stick[0], s.stick[1], this.yaw);
    const call = this.call;
    this.call = '';
    return { tick, side: this.side, sx, sz, mx, mz, held, pick, call };
  }

  /** While the screen is busy (a crew shot, a sheet): what is held now means nothing on the
   *  floor until let go, and nothing pressed now waits for the next tick. */
  hold(s: Snapshot) {
    for (const k of s.held) this.eaten.add(k);
    for (const k of this.eaten) if (!s.held.has(k)) this.eaten.delete(k);
    this.last = new Set(s.held);
    this.menu = null;
    this.latch.see(s);
    this.latch.take(s, true);
  }

  /** A call made from a sheet (the timeout sheet's Plan), sent with the next tick. */
  send(call: string) {
    this.call = call;
  }

  /** A field direction in screen terms, by the locked heading. */
  private toScreen(x: number, z: number): [number, number] {
    const fx = Math.cos(this.yaw),
      fz = Math.sin(this.yaw);
    return [x * -fz + z * fx, x * fx + z * fz];
  }

  /** The D-pad opens a menu; its face buttons pick; the same direction again turns the page
   *  or closes it; left alone it closes. */
  private last = new Set<Slot>();
  private menus(s: Snapshot, f: H.HoopsFrame, dt: number) {
    const before = this.last,
      pressed = (k: Slot) => s.held.has(k) && !before.has(k);
    this.last = new Set(s.held);
    const offense = this.offense(f),
      dirs: [Slot, MenuKind][] = offense
        ? [
            ['up', 'set'],
            ['left', 'pace'],
            ['right', 'go-to'],
            ['down', 'subs'],
          ]
        : [
            ['up', 'defense'],
            ['left', 'coverage'],
            ['right', 'pressure'],
            ['down', 'subs'],
          ];
    if (s.held.has('lb')) return;
    for (const [k, kind] of dirs) {
      if (!pressed(k)) continue;
      if (kind === 'subs') {
        this.wantsSubs = true;
        this.menu = null;
        return;
      }
      if (this.menu?.kind === kind) {
        const pages = Math.ceil(this.menu.options.length / PICK.length);
        if (this.menu.page + 1 < pages) {
          this.menu.page++;
          this.menu.left = 4;
        } else this.menu = null;
      } else this.open(kind, f);
      return;
    }
    if (!this.menu) return;
    this.menu.left -= dt;
    if (this.menu.left <= 0) return void (this.menu = null);
    for (let i = 0; i < PICK.length; i++)
      if (pressed(PICK[i])) {
        this.eaten.add(PICK[i]);
        const o = this.menu.options[this.menu.page * PICK.length + i];
        if (o) this.call = o.call;
        this.menu = null;
        return;
      }
  }
  /** Opens a menu, or picks from it by tap on a phone. */
  open(kind: MenuKind, f: H.HoopsFrame) {
    this.menu = { kind, options: menuOptions(kind, f, this.side, this.home), page: 0, left: 4 };
  }
  choose(i: number) {
    const o = this.menu?.options[i];
    if (o) this.call = o.call;
    this.menu = null;
  }
}

/** A menu's options: the staff's sets (or, at a front-court dead ball, its inbound plays) and
 *  Freelance; the pace; who the sets go to; the defenses, coverages and pressures. */
export function menuOptions(kind: MenuKind, f: H.HoopsFrame, side: string, home: boolean) {
  const calls = f.calls[side];
  const opts: { call: string; label: string }[] = [];
  switch (kind) {
    case 'set': {
      const restart = f.phase === 'set' && f.inbound ? inboundRestart(f, side) : null;
      if (restart)
        for (const p of inboundsFor(restart)) opts.push({ call: `set:${p.id}`, label: p.name });
      else {
        for (const id of [...new Set(calls?.sets ?? [])].slice(0, 4))
          if (SETS[id]) opts.push({ call: `set:${id}`, label: SETS[id].name });
        opts.push({ call: 'set:freelance', label: 'Freelance' });
      }
      break;
    }
    case 'pace':
      for (const p of H.PACES) opts.push({ call: `pace:${p}`, label: PACE_NAMES[p] });
      break;
    case 'go-to':
      for (const p of f.players.filter((x) => x.slot < 5 === home))
        opts.push({ call: `go-to:${(p.slot % 5) + 1}`, label: `#${p.number}` });
      break;
    case 'defense': {
      const ids = [...new Set([calls?.defense, ...DEFENSE_MENU].filter(Boolean) as string[])];
      for (const id of ids.slice(0, 5))
        if (DEFENSES[id]) opts.push({ call: `defense:${id}`, label: DEFENSES[id].name });
      break;
    }
    case 'coverage':
      for (const c of H.COVERAGES) opts.push({ call: `coverage:${c}`, label: COVERAGE_NAMES[c] });
      break;
    case 'pressure':
      for (const c of H.PRESSURES) opts.push({ call: `pressure:${c}`, label: PRESSURE_NAMES[c] });
      break;
  }
  return opts;
}
/** A front-court inbound the person's team is putting in: under the basket or from the side. */
function inboundRestart(f: H.HoopsFrame, side: string): 'baseline' | 'side' | null {
  const b = f.ball,
    a = f.attack[side] ?? 1;
  if (b.x * a <= 0) return null;
  if (Math.abs(b.x) > H.COURT.w / 2) return 'baseline';
  if (Math.abs(b.z) > H.COURT.h / 2) return 'side';
  return null;
}
/** Every inbound play's name, for the screen. */
export const INBOUND_NAMES = Object.fromEntries(Object.values(INBOUNDS).map((p) => [p.id, p.name]));
