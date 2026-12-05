// Football's controls (docs/LIVE_GAME.md, controls and camera): keyboard, gamepad and touch all
// end up as the same few controls, and the controls become the engine's Input for each tick. The
// same key does the obvious thing for the moment (snap before the play, tackle on defense, a
// throw to a receiver in the pocket), so nobody learns twenty bindings. The stick is read against
// the screen and turned into field terms by the camera's heading; a change of heading never turns
// a stick that is already held (it keeps the old mapping until it is let go, or for a second).
//
// No DOM here: the screen's device listeners call `press`, `release` and set the stick, and
// `sample` builds each tick's Input. Everything that decides is here, so it can be tested.
import type { Input } from './core';
import { BUTTON, PRESNAP, presnap, type Frame } from './football';

/** What the person's player is doing, which picks what each control means. */
export type Role =
  | 'presnap-offense'
  | 'presnap-defense'
  | 'kick'
  | 'passer'
  | 'carrier'
  | 'route'
  | 'receiver'
  | 'returner'
  | 'defender'
  | 'lineman'
  | 'watch';

/** The device-neutral controls. */
export type Control =
  | 'action'
  | 'switch'
  | 'catch'
  | 'ball'
  | 'sprint'
  | 'juke'
  | 'spin'
  | 'stiffArm'
  | 'truck'
  | 'hurdle'
  | 'slide'
  | 'throwAway'
  | 'pumpFake'
  | 'power'
  | 'finesse'
  | 'fairCatch'
  | 'secure'
  | 'callBall'
  | 't1'
  | 't2'
  | 't3'
  | 't4'
  | 't5';

const TARGETS = ['t1', 't2', 't3', 't4', 't5'] as const;
const TARGET_BITS = [
  BUTTON.target1,
  BUTTON.target2,
  BUTTON.target3,
  BUTTON.target4,
  BUTTON.target5,
];

/** The person's role from the frame, his player and his side (0 offense or kicking, 1 defense). */
export function roleOf(f: Frame, me: number, side: 0 | 1): Role {
  const p = f.players[me];
  if (!p || f.phase === 'whistle' || f.phase === 'over') return 'watch';
  if (f.kick && f.kick.stage !== 'struck' && side === 0) return 'kick';
  if (f.phase === 'set' || f.phase === 'huddle')
    return side === 0 ? 'presnap-offense' : 'presnap-defense';
  const ours = (f.poss === 0) === (side === 0);
  if (f.ball.holder === me) return f.carrier === me ? 'carrier' : 'passer';
  if (f.carrier === me) return 'carrier';
  if (f.ball.state === 'kick' || (f.ball.state === 'loose' && f.kind !== 'scrimmage' && !ours))
    return ours ? 'defender' : 'returner';
  // a pass in the air: a receiver goes up for it, a defender plays it (and can still switch)
  if (f.ball.state === 'pass') return ours ? 'receiver' : 'defender';
  if (ours) return f.carrier < 0 ? 'route' : 'defender';
  return p.partner >= 0 && f.carrier < 0 ? 'lineman' : 'defender';
}

/** What a keyboard key is (KeyboardEvent.code). Movement, sprint and the menus are separate. */
export const KEYS: Record<string, Control> = {
  Space: 'action',
  KeyQ: 'switch',
  KeyE: 'catch',
  KeyO: 'ball',
  KeyJ: 'juke',
  KeyK: 'spin',
  KeyL: 'stiffArm',
  KeyU: 'truck',
  KeyI: 'hurdle',
  KeyF: 'slide',
  KeyT: 'throwAway',
  KeyR: 'pumpFake',
  Digit1: 't1',
  Digit2: 't2',
  Digit3: 't3',
  Digit4: 't4',
  Digit5: 't5',
};
export const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};
/** The keys that open a change at the line before the snap. */
export const MENU_KEYS: Record<string, Menu> = {
  Tab: 'audible',
  KeyH: 'hot',
  KeyM: 'motion',
  KeyX: 'protect',
};
export type Menu =
  | 'audible'
  | 'hot'
  | 'motion'
  | 'protect'
  | 'line'
  | 'backers'
  | 'coverage'
  | 'blitz';
/** The same four keys or the D-pad open the defense's own changes. */
export const DEFENSE_MENU: Record<'audible' | 'hot' | 'motion' | 'protect', Menu> = {
  audible: 'line',
  hot: 'backers',
  motion: 'coverage',
  protect: 'blitz',
};

/** A gamepad's buttons (the standard mapping) by what they mean in each role. */
export const PAD = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;
export function padControl(role: Role, button: number): Control | null {
  const b = PAD;
  switch (role) {
    case 'passer':
      return ([b.A, b.B, b.X, b.Y, b.RB] as number[]).includes(button)
        ? TARGETS[([b.A, b.B, b.X, b.Y, b.RB] as number[]).indexOf(button)]
        : button === b.LB
          ? 'throwAway'
          : button === b.LT
            ? 'pumpFake'
            : null;
    case 'carrier':
      return button === b.X
        ? 'stiffArm'
        : button === b.Y
          ? 'hurdle'
          : button === b.B
            ? 'slide'
            : button === b.LT
              ? 'ball'
              : button === b.RB
                ? 't1'
                : button === b.A
                  ? 'action'
                  : null;
    case 'receiver':
      return button === b.Y
        ? 'catch'
        : button === b.LT
          ? 'secure'
          : button === b.B
            ? 'switch'
            : null;
    case 'route':
      return button === b.Y ? 'callBall' : null;
    case 'returner':
      return button === b.B ? 'fairCatch' : button === b.A ? 'action' : null;
    case 'lineman':
      return button === b.X
        ? 'power'
        : button === b.Y
          ? 'finesse'
          : button === b.A
            ? 'action'
            : button === b.B
              ? 'switch'
              : null;
    case 'defender':
      return button === b.A
        ? 'action'
        : button === b.B
          ? 'switch'
          : button === b.Y
            ? 'catch'
            : button === b.LT
              ? 'ball'
              : null;
    case 'presnap-offense':
    case 'presnap-defense':
    case 'kick':
      return button === b.A ? 'action' : null;
    default:
      return null;
  }
}

/** One control as the engine's button bit in a role. */
function bitOf(c: Control, role: Role): number {
  switch (c) {
    case 'action':
      return BUTTON.action;
    case 'switch':
      return BUTTON.switch;
    case 'sprint':
      return BUTTON.sprint;
    case 'catch':
      return role === 'route' ? BUTTON.callBall : BUTTON.catch;
    case 'ball':
      return role === 'receiver' ? BUTTON.secure : BUTTON.ball;
    case 'juke':
      return role === 'lineman' ? BUTTON.power : BUTTON.juke;
    case 'spin':
      return role === 'lineman' ? BUTTON.finesse : BUTTON.spin;
    case 'stiffArm':
      return BUTTON.stiffArm;
    case 'truck':
      return BUTTON.truck;
    case 'hurdle':
      return BUTTON.hurdle;
    case 'slide':
      return role === 'returner' ? BUTTON.fairCatch : BUTTON.slide;
    case 'throwAway':
      return BUTTON.throwAway;
    case 'pumpFake':
      return BUTTON.pumpFake;
    case 'power':
      return BUTTON.power;
    case 'finesse':
      return BUTTON.finesse;
    case 'fairCatch':
      return BUTTON.fairCatch;
    case 'secure':
      return BUTTON.secure;
    case 'callBall':
      return BUTTON.callBall;
    default:
      return TARGET_BITS[TARGETS.indexOf(c)] ?? 0;
  }
}

/** A stick past the 12% dead zone, rescaled so the edge of the dead zone reads as zero. */
export function deadZone(x: number, y: number, dz = 0.12): [number, number] {
  const m = Math.hypot(x, y);
  if (m <= dz) return [0, 0];
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [x * k, y * k];
}

/** A screen stick (x right, y up) in field terms for a camera facing `heading`. */
export function toField(sx: number, sy: number, heading: number): [number, number] {
  const fx = Math.cos(heading),
    fz = Math.sin(heading);
  // the screen's right is the heading turned a quarter toward +z
  return [sy * fx - sx * fz, sy * fz + sx * fx];
}
/** A field direction as a screen stick for a camera facing `heading`. */
export function toScreen(x: number, z: number, heading: number): [number, number] {
  const fx = Math.cos(heading),
    fz = Math.sin(heading);
  return [-x * fz + z * fx, x * fx + z * fz];
}

/** Taps, holds and double taps on a receiver's button: a bullet, touch or a lob. */
const HOLD_MS = 200,
  DOUBLE_MS = 220,
  /** A drag shorter than this share of the full lead is a finger's wobble, not a lead. */
  LEAD_MIN = 0.25;
/** A drag this far off a receiver's icon, in CSS pixels, is the full lead. */
export const LEAD_REACH = 80;

/** The person's next player before the snap, cycling through the eligibles (offense) or the
 *  defense left to right as the camera sees it. */
export function cycle(f: Frame, me: number, side: 0 | 1, heading: number, qb: number) {
  const list =
    side === 0
      ? [...new Set([qb, ...f.eligible])].filter((s) => s >= 0)
      : [...Array(11).keys()]
          .map((i) => i + 11)
          .sort(
            (a, b) =>
              toScreen(f.players[a].x, f.players[a].z, heading)[0] -
              toScreen(f.players[b].x, f.players[b].z, heading)[0],
          );
  const i = list.indexOf(me);
  return list[(i + 1) % list.length] ?? me;
}
/** The teammate in the direction a stick points (screen), from the person's player. */
export function pickToward(
  f: Frame,
  me: number,
  side: 0 | 1,
  heading: number,
  sx: number,
  sy: number,
) {
  const [dx, dz] = toField(sx, sy, heading),
    from = f.players[me],
    lo = side === 0 ? 0 : 11;
  let best = -1,
    score = Infinity;
  for (let i = lo; i < lo + 11; i++) {
    if (i === me || f.players[i].down) continue;
    const vx = f.players[i].x - from.x,
      vz = f.players[i].z - from.z,
      d = Math.hypot(vx, vz) || 1,
      cos = (vx * dx + vz * dz) / (d * (Math.hypot(dx, dz) || 1));
    if (cos < Math.cos((50 * Math.PI) / 180)) continue;
    const s = d * (2 - cos);
    if (s < score) {
      score = s;
      best = i;
    }
  }
  return best;
}

/** One person's controls: what is held, what is waiting to go out, and each tick's Input. */
export class Controls {
  /** The screen stick (x right, y up), -1 to 1, before the dead zone. */
  stick: [number, number] = [0, 0];
  sprint = false;
  /** Holding Read the Defense before the snap. */
  reading = false;
  private held = new Set<Control>();
  /** Bits pressed for exactly one tick (a resolved throw, a flick). */
  private pulses: { bits: number; stick?: [number, number] }[] = [];
  private cmds: number[] = [];
  private nextPick = -1;
  private switched = false;
  /** A throw being held: a receiver's icon throws on the release (a drag off it leads him);
   *  a key or a button throws a touch pass the moment the hold is long enough. */
  private down: { n: number; at: number; fired: boolean; onRelease: boolean } | null = null;
  /** The held icon has been dragged off: it stays a drag until it is let go. */
  private dragging = false;
  private tap: { n: number; at: number } | null = null;
  /** A drag off a receiver's icon while the throw is down: the lead it goes out with (screen x
   *  right, y up, -1 to 1). */
  private lead: [number, number] | null = null;
  /** The heading the held stick is read against, kept through a turn until it is let go. */
  private mapHeading: number | null = null;
  private mapSince = 0;
  role: Role = 'watch';

  press(c: Control, now: number, onRelease = false) {
    const n = TARGETS.indexOf(c as (typeof TARGETS)[number]);
    if (n >= 0 && this.role === 'passer') {
      if (this.tap && this.tap.n === n && now - this.tap.at < DOUBLE_MS) {
        this.pulses.push({ bits: TARGET_BITS[n] | BUTTON.lob });
        this.tap = null;
      } else this.down = { n, at: now, fired: false, onRelease };
      this.lead = null;
      this.dragging = false;
      return;
    }
    if (n >= 0) {
      // a pitch or a lateral to a man's icon, or nothing: a press, not a gesture
      this.pulses.push({ bits: TARGET_BITS[n] });
      return;
    }
    this.held.add(c);
  }
  release(c: Control, now: number) {
    const n = TARGETS.indexOf(c as (typeof TARGETS)[number]);
    if (n >= 0) {
      if (this.down && this.down.n === n && !this.down.fired) {
        const long = now - this.down.at >= HOLD_MS;
        // a drag throws on the release, led where it ended up; held long, a touch pass
        if (this.dragging)
          this.pulses.push({
            bits: TARGET_BITS[n] | (long ? BUTTON.touch : 0),
            stick: this.lead ?? [0, 0],
          });
        else if (long) this.pulses.push({ bits: TARGET_BITS[n] | BUTTON.touch });
        else this.tap = { n, at: now };
      }
      if (this.down?.n === n) this.down = null;
      this.lead = null;
      this.dragging = false;
      return;
    }
    this.held.delete(c);
  }
  /** The stick from a device (screen x right, y up, -1 to 1) and whether it sprints. */
  setStick(x: number, y: number, sprint = this.sprint) {
    this.stick = [x, y];
    this.sprint = sprint;
  }
  /** A drag off the icon of the throw being held (screen x right, y up, -1 to 1 of the full
   *  lead): the throw goes out on the release, led that way. Once dragged it stays a drag; back
   *  over the icon it goes out with no lead. */
  setLead(x: number, y: number) {
    if (!this.down || this.down.fired) return;
    const l = Math.hypot(x, y);
    if (l >= LEAD_MIN) this.dragging = true;
    if (!this.dragging) return;
    this.lead = l < LEAD_MIN ? null : l > 1 ? [x / l, y / l] : [x, y];
  }
  /** Lets go of everything, as when the window loses focus or a snap starts or ends: nothing
   *  held or queued carries over. */
  clear() {
    this.held.clear();
    this.stick = [0, 0];
    this.sprint = false;
    this.down = null;
    this.tap = null;
    this.lead = null;
    this.dragging = false;
    this.pulses = [];
    this.cmds = [];
    this.nextPick = -1;
    this.switched = false;
  }
  /** Whether the person asked for another player since the last call (a pick or a switch), so
   *  the camera whips across to him instead of blending. */
  takeSwitch() {
    const s = this.switched;
    this.switched = false;
    return s;
  }
  /** A one-tick press, with the stick it goes with (a flick's direction). */
  pulse(c: Control, stick?: [number, number]) {
    if (c === 'switch') this.switched = true;
    this.pulses.push({ bits: bitOf(c, this.role), stick });
  }
  /** A change at the line, sent on the next tick. */
  command(cmd: number) {
    this.cmds.push(cmd);
  }
  /** The whole kick in one gesture: power 0 to 1, and how far off straight (-1 hooks, 1
   *  slices). */
  strike(power: number, off: number) {
    const p = Math.max(0, Math.min(15, Math.round(power * 15))),
      d = Math.max(0, Math.min(15, Math.round(8 + Math.max(-1, Math.min(1, off)) * 7)));
    this.cmds.push(presnap('strike', (p << 4) | d));
  }
  pick(slot: number) {
    this.nextPick = slot;
    this.switched = true;
  }

  /** The Input for one tick. */
  sample(
    tick: number,
    side: string,
    f: Frame,
    me: number,
    mine: 0 | 1,
    heading: number,
    now: number,
  ): Input {
    this.role = roleOf(f, me, mine);
    // a throw held past the tap is a touch pass; a tap with no second one in time is a bullet
    if (
      this.down &&
      !this.down.fired &&
      !this.down.onRelease &&
      !this.dragging &&
      now - this.down.at >= HOLD_MS
    ) {
      this.pulses.push({ bits: TARGET_BITS[this.down.n] | BUTTON.touch });
      this.down.fired = true;
    }
    if (this.tap && now - this.tap.at >= DOUBLE_MS) {
      this.pulses.push({ bits: TARGET_BITS[this.tap.n] });
      this.tap = null;
    }
    let [x, y] = deadZone(this.stick[0], this.stick[1]);
    // the stick keeps the heading it was pushed under through a turn, until it is let go or a
    // second passes
    const active = x !== 0 || y !== 0;
    if (!active) this.mapHeading = null;
    else if (this.mapHeading === null) {
      this.mapHeading = heading;
      this.mapSince = now;
    } else {
      let d = Math.abs(heading - this.mapHeading) % (2 * Math.PI);
      if (d > Math.PI) d = 2 * Math.PI - d;
      if (d < Math.PI / 2 || now - this.mapSince > 1000) {
        this.mapHeading = heading;
        this.mapSince = now;
      }
    }
    let held = 0;
    for (const c of this.held) held |= bitOf(c, this.role);
    // sprint: the key or trigger, or a phone stick pushed past 85% of its reach
    if (this.sprint) held |= BUTTON.sprint;
    const pulse = this.pulses.shift();
    if (pulse) {
      held |= pulse.bits;
      if (pulse.stick) [x, y] = pulse.stick;
    }
    const [fx, fz] = toField(x, y, this.mapHeading ?? heading);
    const cmd = this.cmds.shift() ?? 0;
    const pick = this.nextPick;
    this.nextPick = -1;
    return {
      tick,
      side,
      sx: Math.round(fx * 100),
      sz: Math.round(fz * 100),
      // the second stick and calls are basketball's (core.ts Input)
      mx: 0,
      mz: 0,
      held,
      pick,
      call: '',
      ...(cmd ? { cmd } : {}),
    };
  }
}

/** The lists each change at the line offers, as the engine's commands. */
export function menuItems(
  menu: Menu,
  f: Frame,
  audibles: { id: string; name: string }[],
): { label: string; cmd: number }[] {
  const icons = f.eligible.length;
  switch (menu) {
    case 'audible':
      return [
        ...audibles.map((a, i) => ({ label: a.name, cmd: presnap('audible', i) })),
        { label: 'Flip Play', cmd: presnap('flip') },
      ];
    case 'hot':
      return Array.from({ length: icons }, (_, i) => ({
        label: `Receiver ${i + 1}`,
        cmd: -1 - i,
      }));
    case 'motion':
      return Array.from({ length: icons }, (_, i) => ({
        label: `Receiver ${i + 1}`,
        cmd: presnap('motion', i),
      }));
    case 'protect':
      return [
        { label: 'Slide Left', cmd: presnap('slide', 0) },
        { label: 'Slide Right', cmd: presnap('slide', 1) },
      ];
    case 'line':
      return [
        { label: 'Slant Left', cmd: presnap('line', 0) },
        { label: 'Slant Right', cmd: presnap('line', 1) },
        { label: 'Pinch', cmd: presnap('line', 2) },
        { label: 'Spread', cmd: presnap('line', 3) },
      ];
    case 'backers':
      return [
        { label: 'Shift to Strength', cmd: presnap('backers', 0) },
        { label: 'Shift Away', cmd: presnap('backers', 1) },
        { label: 'Back Off', cmd: presnap('backers', 3) },
      ];
    case 'coverage':
      return [
        { label: 'Press', cmd: presnap('corners', 0) },
        { label: 'Play Off', cmd: presnap('corners', 1) },
        { label: 'Shade Inside', cmd: presnap('corners', 2) },
        { label: 'Shade Outside', cmd: presnap('corners', 3) },
        { label: 'One High', cmd: presnap('safeties', 1) },
        { label: 'Two High', cmd: presnap('safeties', 2) },
      ];
    case 'blitz':
      return [{ label: 'Show Blitz', cmd: presnap('backers', 2) }];
  }
}
/** A receiver's hot routes, as commands (his icon 0 to 4). */
export const hotRouteCmd = (icon: number, route: number) => presnap('hot', (icon << 4) | route);
export { PRESNAP };
