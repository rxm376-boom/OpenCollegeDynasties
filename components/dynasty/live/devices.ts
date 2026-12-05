// The person's devices on the live screen: the keyboard (with the keys they bound), every
// gamepad the browser sees, and the phone's touch controls, read into one snapshot each drawn
// frame (lib/dynasty/live/pad-input.ts). Whichever device was touched last sets the glyphs the
// screen shows. Key bindings are kept on the device.
import {
  DEFAULT_KEYS,
  KEY_GESTURES,
  active,
  emptySnapshot,
  keyboardSnapshot,
  padSnapshot,
  readKeys,
  teammateKeyIndex,
  type Device,
  type Gesture,
  type KeyMap,
  type Snapshot,
  type Slot,
} from '../../../lib/dynasty/live/pad-input';

const KEYS_STORE = 'cfb.live.keys';
/** How long a swipe's direction steers the move it made, in milliseconds. */
const SWIPE_HELD = 200;

export function loadKeys(): KeyMap {
  try {
    const raw = localStorage.getItem(KEYS_STORE);
    return raw ? readKeys(JSON.parse(raw)) : DEFAULT_KEYS;
  } catch {
    return DEFAULT_KEYS;
  }
}
export function saveKeys(keys: KeyMap) {
  try {
    localStorage.setItem(KEYS_STORE, JSON.stringify(keys));
  } catch {
    // a private window keeps the bindings for this game only
  }
}

/** What the touch controls hold, written by the touch layer and read here each frame. */
export class TouchState {
  stick: [number, number] = [0, 0];
  held: Snapshot['held'] = new Set();
  handsUp = false;
  gesture: Gesture | null = null;
  tapped: Snapshot['tapped'] = null;
  moveDir: [number, number] | null = null;
  /** When the last swipe ended: its direction steers the move for a moment, then lets go. */
  movedAt = 0;
  /** Touched since the last read. */
  touched = false;
  press(slot: Slot, on: boolean) {
    if (on) this.held.add(slot);
    else this.held.delete(slot);
    this.touched = true;
  }
  move(x: number, y: number) {
    this.stick = [x, y];
    this.touched = true;
  }
  hands(up: boolean) {
    this.handsUp = up;
    this.touched = true;
  }
  swipe(g: Gesture, dir: [number, number] | null) {
    this.gesture = g;
    this.moveDir = dir;
    this.movedAt = performance.now();
    this.touched = true;
  }
}

export class Devices {
  keys: KeyMap = loadKeys();
  last: Device = 'keyboard';
  readonly touch = new TouchState();
  private down = new Set<string>();
  private gestures: { gesture: Gesture; direction: Snapshot['stick'] }[] = [];
  private menuPressed = false;
  private target: number | null = null;
  private tapped: Snapshot['tapped'] = null;
  /** While a key is being rebound, the next key goes there instead of the game. */
  private capture: ((code: string) => void) | null = null;
  /** Route the next key to rebinding, or cancel an outstanding request. */
  listen(got: ((code: string) => void) | null) {
    this.capture = got;
  }
  /** New key bindings, kept on this device. */
  rebind(keys: KeyMap) {
    this.keys = keys;
    saveKeys(keys);
  }

  private onDown = (e: KeyboardEvent) => {
    if (this.capture) {
      e.preventDefault();
      const c = this.capture;
      this.capture = null;
      c(e.code);
      return;
    }
    if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea, [role="dialog"]'))
      return;
    if (!this.bound(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    this.down.add(e.code);
    if (this.keys.menu.includes(e.code)) this.menuPressed = true;
    this.last = 'keyboard';
    const move = KEY_GESTURES.find(([action]) => this.keys[action].includes(e.code));
    if (move && this.gestures.length < 3)
      this.gestures.push({ gesture: move[1], direction: keyboardSnapshot(this.down, this.keys).stick });
    this.target = teammateKeyIndex(e.code, this.keys) ?? this.target;
  };
  private onUp = (e: KeyboardEvent) => {
    this.down.delete(e.code);
  };
  private onBlur = () => {
    this.down.clear();
    this.gestures.length = 0;
    this.menuPressed = false;
  };

  attach() {
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }
  detach() {
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.onBlur);
  }
  private bound(code: string) {
    return Object.values(this.keys).some((codes) => codes.includes(code));
  }
  /** A player clicked on the court: pass or switch to him. */
  click(slot: number, long = false) {
    this.tapped = { slot, long };
  }

  /** This drawn frame's snapshot from whichever device the person is using. */
  read(): Snapshot {
    const pads =
      typeof navigator !== 'undefined' && navigator.getGamepads
        ? [...navigator.getGamepads()].filter((p): p is Gamepad => !!p && p.connected)
        : [];
    const t = this.touch;
    if (t.touched) {
      t.touched = false;
      this.last = 'touch';
    }
    for (const p of pads) {
      const s = padSnapshot(p);
      if (active(s)) {
        this.last = s.device;
        return this.finish(s);
      }
    }
    if (this.last === 'touch') {
      const s = emptySnapshot('touch');
      s.stick = t.stick;
      s.held = new Set(t.held);
      s.handsUp = t.handsUp;
      s.gesture = t.gesture;
      s.tapped = t.tapped;
      if (t.moveDir && performance.now() - t.movedAt > SWIPE_HELD) t.moveDir = null;
      s.moveDir = t.moveDir;
      t.gesture = null;
      t.tapped = null;
      return this.finish(s);
    }
    if ((this.last === 'xbox' || this.last === 'playstation') && pads[0])
      return this.finish(padSnapshot(pads[0]));
    return this.finish(keyboardSnapshot(this.down, this.keys));
  }
  private finish(s: Snapshot): Snapshot {
    if (this.menuPressed) s.held.add('menu');
    this.menuPressed = false;
    const move = this.gestures.shift();
    if (move) {
      s.gesture = move.gesture;
      s.moveDir = move.direction;
    }
    if (this.target !== null) s.target = this.target;
    if (this.tapped) s.tapped = this.tapped;
    this.target = null;
    this.tapped = null;
    return s;
  }
  /** A short rumble where the device has one. */
  rumble(strength: number, ms: number) {
    if (this.last === 'touch') {
      navigator.vibrate?.(Math.min(ms, 60));
      return;
    }
    for (const p of navigator.getGamepads?.() ?? []) {
      const a = (
        p as
          | (Gamepad & {
              vibrationActuator?: { playEffect?: (kind: string, o: object) => unknown };
            })
          | null
      )?.vibrationActuator;
      a?.playEffect?.('dual-rumble', {
        duration: ms,
        strongMagnitude: strength,
        weakMagnitude: strength * 0.6,
      });
    }
  }
}
