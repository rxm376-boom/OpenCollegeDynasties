// The keyboard and any gamepad the browser sees, onto the live controls
// (lib/dynasty/live/football-controls.ts). Each device keeps its own layout: the keys and buttons
// mean the obvious thing for the moment, and the screen gets the few things that aren't engine
// inputs (pause, the pre-snap menus, reading the defense, cycling and pointing at a player).
import {
  Controls,
  KEYS,
  MENU_KEYS,
  MOVE_KEYS,
  PAD,
  padControl,
  type Control,
  type Menu,
} from '../../../lib/dynasty/live/football-controls';

export type Hooks = {
  pause: () => void;
  /** A pre-snap menu key or D-pad direction; the screen opens the offense's or defense's list. */
  menu: (m: Menu) => void;
  /** While a menu is open: a digit picks, a direction moves, confirm picks, back closes. Returns
   *  true when the menu took the press. */
  menuKey: (key: 'up' | 'down' | 'confirm' | 'back' | number) => boolean;
  /** The next player before the snap. */
  cycle: () => void;
  /** Pick the teammate the stick points at (screen x right, y up). */
  pointAt: (sx: number, sy: number) => void;
  /** The kick meter's power right now, for a stick's strike, and its stage (null: no kick). */
  kickPower: () => number;
  kickStage: () => 'aim' | 'power' | 'accuracy' | 'struck' | null;
  /** Off the field (a call sheet, the toss, a sheet, halftime): the D-pad moves between the
   *  screen's buttons, A presses, B goes back. Returns true when the screen took the press. */
  navigate: (key: 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back') => boolean;
  /** Any button: true when it skipped a presentation shot. */
  anyButton: () => boolean;
};

/** The keyboard: WASD or the arrows, Shift to sprint, the design's keys for the rest. */
export function keyboard(c: Controls, h: Hooks) {
  const moves = new Set<string>();
  let qAt = -1;
  const stick = () => {
    let x = 0,
      y = 0;
    for (const k of moves) {
      x += MOVE_KEYS[k][0];
      y += MOVE_KEYS[k][1];
    }
    const m = Math.hypot(x, y) || 1;
    c.stick = [x / m, y / m];
  };
  const typing = (e: KeyboardEvent) => {
    return (e.target as HTMLElement | null)?.closest?.(
      'input, select, textarea, [role="dialog"], [role="alertdialog"]',
    );
  };
  const down = (e: KeyboardEvent) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const code = e.code,
      now = performance.now();
    // a held Enter or Escape doesn't run through the shots or open and close the pause
    if (e.repeat && (code === 'Enter' || code === 'Escape')) {
      e.preventDefault();
      return;
    }
    if (code === 'Escape') {
      if (!h.menuKey('back')) h.pause();
      e.preventDefault();
      return;
    }
    if (/^Digit[1-9]$/.test(code) && h.menuKey(Number(code.slice(5)))) {
      e.preventDefault();
      return;
    }
    if (
      (code === 'Enter' && h.menuKey('confirm')) ||
      ((code === 'ArrowUp' || code === 'ArrowDown') &&
        h.menuKey(code === 'ArrowUp' ? 'up' : 'down'))
    ) {
      e.preventDefault();
      return;
    }
    if (e.repeat) {
      if (code === 'Space' || code === 'Tab' || code.startsWith('Arrow')) e.preventDefault();
      return;
    }
    if (MOVE_KEYS[code]) {
      moves.add(code);
      stick();
      e.preventDefault();
      return;
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      c.sprint = true;
      return;
    }
    const before = c.role === 'presnap-offense' || c.role === 'presnap-defense';
    if (MENU_KEYS[code] && before) {
      h.menu(MENU_KEYS[code]);
      e.preventDefault();
      return;
    }
    if (code === 'KeyR' && before) {
      c.reading = true;
      return;
    }
    if (code === 'KeyQ') {
      qAt = now;
      return;
    }
    const ctl = KEYS[code];
    if (ctl) {
      c.press(ctl, now);
      if (code === 'Space') e.preventDefault();
    }
  };
  const up = (e: KeyboardEvent) => {
    const code = e.code,
      now = performance.now();
    if (MOVE_KEYS[code]) {
      moves.delete(code);
      stick();
      return;
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      c.sprint = false;
      return;
    }
    if (code === 'KeyR') c.reading = false;
    if (code === 'KeyQ' && qAt >= 0) {
      // a tap switches (or cycles before the snap); held with a direction, points at a man
      const held = now - qAt > 250,
        [sx, sy] = c.stick;
      qAt = -1;
      if (held && (sx || sy)) h.pointAt(sx, sy);
      else if (c.role === 'presnap-offense' || c.role === 'presnap-defense') h.cycle();
      else c.pulse('switch');
      return;
    }
    const ctl = KEYS[code];
    if (ctl) c.release(ctl, now);
  };
  const blur = () => {
    moves.clear();
    c.clear();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}

/** A gamepad, read once a frame: the left stick moves, the right trigger sprints, the buttons
 *  follow the role, and the right stick flicks moves, points at a defender or kicks. */
export class Gamepad {
  private prev: boolean[] = [];
  private held = new Map<number, Control>();
  private flicked = false;
  private kickBack = false;
  private kickHeld = false;
  private kickToggle = 0;
  private moving = false;
  private sprinting = false;
  active = false;

  /** Reads the pad and returns whether the person used it this frame. */
  poll(c: Controls, h: Hooks, now: number): boolean {
    const pads =
      typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const g =
      [...pads].find((p) => p && p.connected && p.mapping === 'standard') ??
      [...pads].find(Boolean);
    if (!g) {
      if (this.active) c.clear();
      this.active = false;
      return false;
    }
    const pressed = g.buttons.map((b) => b.pressed || b.value > 0.4);
    const edge = (i: number) => pressed[i] && !this.prev[i],
      release = (i: number) => !pressed[i] && this.prev[i];
    const lx = g.axes[0] ?? 0,
      ly = -(g.axes[1] ?? 0),
      stickOn = Math.hypot(lx, ly) > 0.12,
      sprint = (g.buttons[PAD.RT]?.value ?? 0) > 0.3,
      anyEdge = pressed.some((p, i) => p && !this.prev[i]);
    const used = anyEdge || stickOn;
    if (used) this.active = true;
    if (!this.active) return false;
    // the pad writes the stick and sprint only while it is moving them (and once to let go), so
    // a pad left on the desk never holds the keyboard's or the phone's stick at zero
    if (stickOn || this.moving) c.setStick(stickOn ? lx : 0, stickOn ? ly : 0, c.sprint);
    this.moving = stickOn;
    if (sprint !== this.sprinting) c.setStick(c.stick[0], c.stick[1], sprint);
    this.sprinting = sprint;
    const before = c.role === 'presnap-offense' || c.role === 'presnap-defense';
    if (edge(PAD.START)) {
      h.pause();
      return this.save(pressed, used);
    }
    // any button skips a shot
    if (anyEdge && h.anyButton()) return this.save(pressed, used);
    // off the field: the screen's buttons
    for (const [i, key] of [
      [PAD.UP, 'up'],
      [PAD.DOWN, 'down'],
      [PAD.LEFT, 'left'],
      [PAD.RIGHT, 'right'],
      [PAD.A, 'confirm'],
      [PAD.B, 'back'],
    ] as const)
      if (edge(i) && h.navigate(key)) return this.save(pressed, used);
    // a menu open: the D-pad moves, A picks, B closes
    if (edge(PAD.UP) && h.menuKey('up')) return this.save(pressed, used);
    if (edge(PAD.DOWN) && h.menuKey('down')) return this.save(pressed, used);
    if (edge(PAD.A) && h.menuKey('confirm')) return this.save(pressed, used);
    if (edge(PAD.B) && h.menuKey('back')) return this.save(pressed, used);
    if (before) {
      const off = c.role === 'presnap-offense';
      if (edge(PAD.UP)) h.menu(off ? 'audible' : 'line');
      if (edge(PAD.RIGHT)) h.menu(off ? 'hot' : 'backers');
      if (edge(PAD.LEFT)) h.menu(off ? 'motion' : 'coverage');
      if (edge(PAD.DOWN)) h.menu(off ? 'protect' : 'blitz');
      if (edge(PAD.LB)) h.cycle();
      c.reading = off && pressed[PAD.Y];
    }
    for (let i = 0; i < pressed.length; i++) {
      if (edge(i)) {
        const ctl = padControl(c.role, i);
        if (ctl) {
          c.press(ctl, now);
          this.held.set(i, ctl);
        }
      } else if (release(i) && this.held.has(i)) {
        c.release(this.held.get(i)!, now);
        this.held.delete(i);
      }
    }
    // the right stick: screen x right, y up
    const rx = g.axes[2] ?? 0,
      ry = -(g.axes[3] ?? 0),
      rm = Math.hypot(rx, ry);
    if (c.role === 'kick') {
      // pull back to build the kick, push it through to strike: how straight is the accuracy
      if (ry < -0.5 && !this.kickBack) {
        this.kickBack = true;
        this.kickHeld = true;
        c.press('action', now);
      } else if (this.kickBack && ry > 0.6) {
        this.kickBack = false;
        this.kickHeld = false;
        // a pull made before the kicker was set never started the meter: no kick yet
        if (h.kickStage() === 'power')
          c.strike(h.kickPower(), Math.atan2(rx, ry) / ((30 * Math.PI) / 180));
        c.release('action', now);
      } else if (this.kickBack && h.kickStage() === 'aim' && now - this.kickToggle > 70) {
        // pulled back before the kicker was set: press again (a few ticks apart, so the engine
        // sees each edge) until the meter starts
        this.kickToggle = now;
        if (this.kickHeld) c.release('action', now);
        else c.press('action', now);
        this.kickHeld = !this.kickHeld;
      }
    } else if (rm > 0.8 && !this.flicked) {
      this.flicked = true;
      if (c.role === 'carrier') {
        if (Math.abs(rx) > Math.abs(ry)) c.pulse('juke', [Math.sign(rx), 0]);
        else c.pulse(ry > 0 ? 'truck' : 'spin');
      } else if (c.role === 'defender' || c.role === 'receiver' || c.role === 'lineman')
        h.pointAt(rx, ry);
    } else if (rm < 0.3) this.flicked = false;
    return this.save(pressed, used || rm > 0.3);
  }
  private save(p: boolean[], used: boolean) {
    this.prev = p;
    return used;
  }
}
