// The controls layer both sports' live screens share: every device (a gamepad, a keyboard, a
// phone's touch) is read into the same snapshot of physical controls, presses seen in any drawn
// frame are latched until the next engine tick so a tap is never lost, and the second stick's
// flicks, half circles and holds are read as moves. Each sport turns a snapshot into its own
// engine input (hoops-input.ts). Nothing here knows the sport.

/** The physical controls, named for the gamepad; the keyboard and touch fill the same ones. */
export const SLOTS = [
  'south',
  'east',
  'west',
  'north',
  'lb',
  'rb',
  'lt',
  'rt',
  'rsClick',
  'view',
  'menu',
  'up',
  'down',
  'left',
  'right',
] as const;
export type Slot = (typeof SLOTS)[number];

export type Device = 'xbox' | 'playstation' | 'keyboard' | 'touch';

/** The second stick's moves, read from its gestures (or a key, or a swipe). */
export type Gesture =
  | 'crossover'
  | 'between-legs'
  | 'behind-back'
  | 'hesitation'
  | 'spin'
  | 'step-back'
  | 'size-up';

/** One drawn frame of a device: the move stick and the second stick in screen terms (x right,
 *  y up, -1 to 1), the controls held, and anything a tap or a swipe picked. */
export type Snapshot = {
  device: Device;
  stick: [number, number];
  aim: [number, number];
  held: Set<Slot>;
  /** A move the device read this frame (a key, a swipe); the second stick's are read here. */
  gesture: Gesture | null;
  /** A direction for a finish or a post move, in screen terms, or null. */
  moveDir: [number, number] | null;
  /** A player tapped or clicked, by slot, and whether it was a long press (a lob). */
  tapped: { slot: number; long: boolean } | null;
  /** A teammate's number key (0–3), the keyboard's pass or switch to him. */
  target: number | null;
  /** Hands up held on its own control (a key, a touch hold); the gamepad uses the second
   *  stick pushed up instead. */
  handsUp: boolean;
};
export const emptySnapshot = (device: Device = 'keyboard'): Snapshot => ({
  device,
  stick: [0, 0],
  aim: [0, 0],
  held: new Set(),
  gesture: null,
  moveDir: null,
  tapped: null,
  target: null,
  handsUp: false,
});

/**
 * Presses latched between engine ticks. The screen draws faster or slower than 60 a second; a
 * press seen in any drawn frame counts for the next tick even if it was let go before it.
 */
export class Latch {
  private pressed = new Set<Slot>();
  private gestures: { gesture: Gesture; direction: Snapshot['moveDir'] }[] = [];
  private tapped: Snapshot['tapped'] = null;
  private target: number | null = null;
  private last = new Set<Slot>();
  /** Every drawn frame. */
  see(s: Snapshot) {
    for (const k of s.held) if (!this.last.has(k)) this.pressed.add(k);
    this.last = new Set(s.held);
    if (s.gesture && this.gestures.length < 3)
      this.gestures.push({
        gesture: s.gesture,
        direction: s.moveDir ?? (s.device === 'keyboard' ? s.stick : s.aim),
      });
    if (s.tapped) this.tapped = s.tapped;
    if (s.target !== null) this.target = s.target;
  }
  /** For one engine tick: what is held now plus anything pressed since the last tick. The
   *  latched presses are cleared once taken. */
  take(s: Snapshot, discardGestures = false) {
    const held = new Set([...s.held, ...this.pressed]);
    const move = this.gestures.shift();
    const out = {
      held,
      gesture: move?.gesture ?? null,
      gestureDir: move?.direction ?? null,
      tapped: this.tapped,
      target: this.target,
    };
    this.pressed.clear();
    if (discardGestures) this.gestures.length = 0;
    this.tapped = null;
    this.target = null;
    return out;
  }
}

/**
 * Reads the second stick's gestures, against the direction toward the rim (forward) in screen
 * terms: a flick across is a crossover, back and across between the legs, straight back at
 * speed behind the back, toward the rim a hesitation, away from it while slow a step back; a half
 * circle is a spin; held sideways while standing, a size-up.
 */
export class Gestures {
  private was = false;
  private sweep = 0;
  private lastAng = 0;
  private since = 0;
  private side = 0;
  private fired = false;
  /** Each drawn frame: the second stick, the forward direction toward the rim in screen terms
   *  (radians), whether the handler is moving fast, and the frame time. */
  read(aim: [number, number], forward: number, moving: boolean, dt: number): Gesture | null {
    const r = Math.hypot(aim[0], aim[1]),
      ang = Math.atan2(aim[1], aim[0]);
    if (r < 0.35) {
      this.was = false;
      this.sweep = 0;
      this.side = 0;
      this.fired = false;
      return null;
    }
    if (!this.was) {
      this.was = true;
      this.lastAng = ang;
      this.sweep = 0;
      this.since = 0;
      this.fired = false;
    }
    this.since += dt;
    this.sweep += wrap(ang - this.lastAng);
    this.lastAng = ang;
    if (Math.abs(this.sweep) > (150 * Math.PI) / 180 && this.since < 0.5) {
      this.sweep = 0;
      this.fired = true;
      return 'spin';
    }
    if (this.fired || r < 0.75) return null;
    const rel = Math.abs(wrap(ang - forward)) * (180 / Math.PI);
    // held sideways while standing: rhythm dribbles
    if (rel > 60 && rel < 120 && !moving) {
      this.side += dt;
      if (this.side >= 0.3) {
        this.fired = true;
        return 'size-up';
      }
      return null;
    }
    // a flick: it fires once on the way out
    this.fired = true;
    if (rel < 35) return 'hesitation';
    if (rel > 145) return moving ? 'behind-back' : 'step-back';
    if (rel > 120) return 'between-legs';
    return 'crossover';
  }
}

export function wrap(a: number) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Which gamepad family a device id reads as, for its button glyphs. */
export function padFamily(id: string): Device {
  return /playstation|dualshock|dualsense|054c/i.test(id) ? 'playstation' : 'xbox';
}

/** The glyph a control shows on screen for the device last touched. */
export function glyph(device: Device, slot: Slot, keys: KeyMap = DEFAULT_KEYS): string {
  if (device === 'keyboard') return keyName(keys[slot]?.[0] ?? '');
  if (device === 'touch') return '';
  const ps = device === 'playstation';
  const g: Record<Slot, string> = {
    south: ps ? '✕' : 'A',
    east: ps ? '○' : 'B',
    west: ps ? '□' : 'X',
    north: ps ? '△' : 'Y',
    lb: ps ? 'L1' : 'LB',
    rb: ps ? 'R1' : 'RB',
    lt: ps ? 'L2' : 'LT',
    rt: ps ? 'R2' : 'RT',
    rsClick: ps ? 'R3' : 'RS',
    view: ps ? 'Pad' : 'View',
    menu: ps ? 'Options' : 'Menu',
    up: '▲',
    down: '▼',
    left: '◀',
    right: '▶',
  };
  return g[slot];
}

// ---------------------------------------------------------------------------------------------
// The keyboard

/** Keys bound to each control (KeyboardEvent.code), and the extra keys the keyboard has. */
export type KeyMap = Record<Slot, string[]> & {
  moveUp: string[];
  moveDown: string[];
  moveLeft: string[];
  moveRight: string[];
  handsUp: string[];
  crossover: string[];
  spin: string[];
  hesitation: string[];
  stepBack: string[];
  behindBack: string[];
  betweenLegs: string[];
  sizeUp: string[];
  target1: string[];
  target2: string[];
  target3: string[];
  target4: string[];
};
export type KeyAction = keyof KeyMap;

export const TEAMMATE_KEYS = ['target1', 'target2', 'target3', 'target4'] as const;

export function teammateKeyIndex(code: string, keys: KeyMap) {
  const index = TEAMMATE_KEYS.findIndex((key) => keys[key].includes(code));
  return index < 0 ? null : index;
}

/** The layout: the left hand moves and makes moves; the I J K L diamond sits where a gamepad's
 *  face buttons do. */
export const DEFAULT_KEYS: KeyMap = {
  south: ['KeyK'],
  east: ['KeyL'],
  west: ['KeyJ'],
  north: ['KeyI'],
  lb: ['KeyU'],
  rb: ['KeyO'],
  lt: ['Space'],
  rt: ['ShiftLeft', 'ShiftRight'],
  rsClick: ['KeyG'],
  view: ['KeyT'],
  menu: ['Escape'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  moveUp: ['KeyW'],
  moveDown: ['KeyS'],
  moveLeft: ['KeyA'],
  moveRight: ['KeyD'],
  handsUp: ['KeyH'],
  crossover: ['KeyQ'],
  spin: ['KeyE'],
  hesitation: ['KeyR'],
  stepBack: ['KeyF'],
  behindBack: ['KeyZ'],
  betweenLegs: ['KeyX'],
  sizeUp: ['KeyC'],
  target1: ['Digit1'],
  target2: ['Digit2'],
  target3: ['Digit3'],
  target4: ['Digit4'],
};

/** A stored key map made safe: anything missing or malformed keeps its default. */
export function readKeys(v: unknown): KeyMap {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_KEYS };
  for (const k of Object.keys(DEFAULT_KEYS) as KeyAction[]) {
    const x = o[k];
    if (Array.isArray(x) && x.length && x.every((c) => typeof c === 'string' && c.length < 24))
      out[k] = x as string[];
  }
  return out;
}
/** Binds a key to an action, taking it off any other action that had it. */
export function rebind(keys: KeyMap, action: KeyAction, code: string): KeyMap {
  const out = { ...keys } as KeyMap;
  for (const k of Object.keys(out) as KeyAction[])
    if (out[k].includes(code)) out[k] = out[k].filter((c) => c !== code);
  out[action] = [code];
  return out;
}
/** A key code as a person reads it. */
export function keyName(code: string) {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const names: Record<string, string> = {
    Space: 'Space',
    ShiftLeft: 'Shift',
    ShiftRight: 'Shift',
    Escape: 'Esc',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };
  return names[code] ?? code;
}

/** The keyboard's snapshot from the keys down. Move keys after a shoot press give the finish's
 *  direction (a euro step across, a hop step toward the rim), and in the post the step back key
 *  with shoot is the fadeaway: the sport reads `moveDir`. */
export function keyboardSnapshot(down: Set<string>, keys: KeyMap): Snapshot {
  const on = (a: KeyAction) => keys[a].some((c) => down.has(c));
  const s = emptySnapshot('keyboard');
  const x = (on('moveRight') ? 1 : 0) - (on('moveLeft') ? 1 : 0),
    y = (on('moveUp') ? 1 : 0) - (on('moveDown') ? 1 : 0),
    l = Math.hypot(x, y) || 1;
  s.stick = [x / l, y / l];
  for (const slot of SLOTS) if (on(slot)) s.held.add(slot);
  s.handsUp = on('handsUp');
  return s;
}
/** The keyboard's move keys as gestures, on the press. */
export const KEY_GESTURES: [KeyAction, Gesture][] = [
  ['crossover', 'crossover'],
  ['spin', 'spin'],
  ['hesitation', 'hesitation'],
  ['stepBack', 'step-back'],
  ['behindBack', 'behind-back'],
  ['betweenLegs', 'between-legs'],
  ['sizeUp', 'size-up'],
];

// ---------------------------------------------------------------------------------------------
// The gamepad (the Gamepad API's standard mapping)

const PAD_BUTTONS: [number, Slot][] = [
  [0, 'south'],
  [1, 'east'],
  [2, 'west'],
  [3, 'north'],
  [4, 'lb'],
  [5, 'rb'],
  [6, 'lt'],
  [7, 'rt'],
  [8, 'view'],
  [9, 'menu'],
  [11, 'rsClick'],
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
];
/** A gamepad's snapshot: buttons, both sticks with a dead zone, triggers past halfway. */
export function padSnapshot(p: {
  id: string;
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}): Snapshot {
  const s = emptySnapshot(padFamily(p.id));
  const dz = (x: number, y: number): [number, number] => {
    const r = Math.hypot(x, y);
    if (r < 0.18) return [0, 0];
    const k = Math.min(1, (r - 0.18) / 0.82) / r;
    return [x * k, y * k];
  };
  // the API's y runs down; the screen's up
  s.stick = dz(p.axes[0] ?? 0, -(p.axes[1] ?? 0));
  s.aim = dz(p.axes[2] ?? 0, -(p.axes[3] ?? 0));
  for (const [i, slot] of PAD_BUTTONS) {
    const b = p.buttons[i];
    if (b && (b.pressed || b.value > 0.5)) s.held.add(slot);
  }
  return s;
}
/** Whether a snapshot shows the person touching anything, so the screen knows which device
 *  they used last. */
export function active(s: Snapshot) {
  return (
    s.held.size > 0 ||
    Math.hypot(...s.stick) > 0.3 ||
    Math.hypot(...s.aim) > 0.3 ||
    !!s.gesture ||
    !!s.tapped ||
    s.target !== null ||
    s.handsUp
  );
}
