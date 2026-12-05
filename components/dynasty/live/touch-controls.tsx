// Two thumb zones: movement on the left, actions and dribble gestures on the right.
import { useEffect, useRef, useState, type PointerEvent as PE } from 'react';
import type { Gesture, Slot } from '../../../lib/dynasty/live/pad-input';
import type { TouchState } from './devices';
import { TouchStick, type StickPosition } from './touch-stick';

type Action = [position: string, label: string, slot: Slot];
const OFFENSE: Action[] = [
  ['main', 'Shoot', 'west'],
  ['inside', 'Pick', 'rb'],
  ['low', 'Pass', 'south'],
  ['alt', 'Lob', 'north'],
  ['outer', 'Protect', 'lt'],
];
const DEFENSE: Action[] = [
  ['main', 'Block', 'north'],
  ['inside', 'Double', 'rb'],
  ['low', 'Steal', 'west'],
  ['alt', 'Switch', 'south'],
  ['outer', 'Defend', 'lt'],
];

export function TouchControls({
  state,
  offense,
  forward,
  callsOpen,
  onCalls,
}: {
  state: TouchState;
  offense: boolean;
  /** The direction toward the rim on the screen, in radians (x right, y up), for the swipes. */
  forward: () => number;
  callsOpen: boolean;
  onCalls: () => void;
}) {
  const stick = useRef<(StickPosition & { id: number }) | null>(null);
  const [thumb, setThumb] = useState<StickPosition | null>(null);
  const swipe = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
    path: [number, number][];
  } | null>(null);
  const start = useRef<Record<number, { y: number; slot: Slot }>>({});
  const [gestureThumb, setGestureThumb] = useState<StickPosition | null>(null);
  useEffect(
    () => () => {
      state.move(0, 0);
      state.gesture = null;
      state.moveDir = null;
    },
    [state],
  );
  useEffect(
    () => () => {
      swipe.current = null;
      setGestureThumb(null);
      for (const { slot } of Object.values(start.current)) state.press(slot, false);
      start.current = {};
      state.hands(false);
    },
    [offense, state],
  );

  const stickDown = (e: PE) => {
    if (stick.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    stick.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    setThumb(stick.current);
    state.move(0, 0);
  };
  const stickMove = (e: PE) => {
    const at = stick.current;
    if (e.pointerId !== at?.id) return;
    const r = 56,
      dx = e.clientX - at.x,
      dy = e.clientY - at.y,
      l = Math.hypot(dx, dy),
      k = l > r ? r / l : 1;
    setThumb({ ...at, dx: dx * k, dy: dy * k });
    state.move((dx * k) / r, -(dy * k) / r);
  };
  const stickUp = (e: PE) => {
    if (e.pointerId !== stick.current?.id) return;
    stick.current = null;
    setThumb(null);
    state.move(0, 0);
  };

  // The right stick's swipes are dribble moves.
  const swipeDown = (e: PE) => {
    if (swipe.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), path: [] };
  };
  const swipeMove = (e: PE) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x,
      dy = e.clientY - s.y,
      scale = Math.min(1, 20 / (Math.hypot(dx, dy) || 1));
    s.path.push([dx, -dy]);
    setGestureThumb({
      x: e.currentTarget.clientWidth / 2,
      y: e.currentTarget.clientHeight * 0.42,
      dx: dx * scale,
      dy: dy * scale,
    });
  };
  const swipeCancel = (e: PE) => {
    if (swipe.current?.id !== e.pointerId) return;
    swipe.current = null;
    setGestureThumb(null);
  };
  const swipeUp = (e: PE) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    swipeCancel(e);
    const dx = e.clientX - s.x,
      dy = -(e.clientY - s.y),
      held = performance.now() - s.t;
    let g: Gesture | null = null;
    if (Math.hypot(dx, dy) < 14) g = held > 300 ? 'size-up' : null;
    else if (turned(s.path) > 2.4) g = 'spin';
    else {
      const rel = (Math.abs(wrap(Math.atan2(dy, dx) - forward())) * 180) / Math.PI;
      g =
        rel < 35
          ? 'hesitation'
          : rel > 145
            ? 'step-back'
            : rel > 120
              ? 'between-legs'
              : 'crossover';
    }
    if (g) state.swipe(g, Math.hypot(dx, dy) > 14 ? norm(dx, dy) : null);
  };

  // Down from Pass is a bounce pass, down from Block a charge, up from Steal hands up.
  const btnDown = (slot: Slot, e: PE) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    start.current[e.pointerId] = { y: e.clientY, slot };
    state.press(slot, true);
  };
  const btnMove = (e: PE) => {
    const s = start.current[e.pointerId];
    if (!s) return;
    const dy = e.clientY - s.y;
    if (dy > 28 && (offense ? s.slot === 'south' : s.slot === 'north')) {
      state.press(s.slot, false);
      state.press('east', true);
      s.slot = 'east';
    }
    if (dy < -28 && s.slot === 'west' && !offense) {
      state.press('west', false);
      state.hands(true);
    }
  };
  const btnUp = (e: PE) => {
    const s = start.current[e.pointerId];
    if (!s) return;
    delete start.current[e.pointerId];
    state.press(s.slot, false);
    if (s.slot === 'west') state.hands(false);
  };

  return (
    <div className="court-touch">
      <div
        className="court-touch-left"
        onPointerDown={stickDown}
        onPointerMove={stickMove}
        onPointerUp={stickUp}
        onPointerCancel={stickUp}
        onLostPointerCapture={stickUp}
      />
      <TouchStick at={thumb} />
      <div className="live-touch-actions court-touch-actions">
        {(offense ? OFFENSE : DEFENSE).map(([position, label, slot]) => (
          <button
            key={position}
            type="button"
            className={`live-touch-action action-${position}`}
            onPointerDown={(e) => btnDown(slot, e)}
            onPointerMove={btnMove}
            onPointerUp={btnUp}
            onPointerCancel={btnUp}
            onLostPointerCapture={btnUp}
          >
            {label}
          </button>
        ))}
        {offense && (
          <div
            className="court-touch-moves"
            onPointerDown={swipeDown}
            onPointerMove={swipeMove}
            onPointerUp={swipeUp}
            onPointerCancel={swipeCancel}
            onLostPointerCapture={swipeCancel}
          >
            <TouchStick at={gestureThumb} />
            <span>Moves</span>
          </div>
        )}
      </div>
      <div className="court-touch-toolbar">
        <button
          type="button"
          className="court-touch-chip"
          aria-haspopup="menu"
          aria-expanded={callsOpen}
          onClick={onCalls}
        >
          Calls
        </button>
      </div>
      <button
        type="button"
        className="court-touch-chip at-right"
        onPointerDown={(e) => btnDown('view', e)}
        onPointerUp={btnUp}
        onPointerCancel={btnUp}
        onLostPointerCapture={btnUp}
      >
        Timeout
      </button>
    </div>
  );
}

function wrap(a: number) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
function norm(x: number, y: number): [number, number] {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}
/** How far a path turned, in radians: a circle is a spin. */
function turned(path: [number, number][]) {
  let sum = 0;
  for (let i = 2; i < path.length; i++) {
    const a = Math.atan2(path[i - 1][1] - path[i - 2][1], path[i - 1][0] - path[i - 2][0]),
      b = Math.atan2(path[i][1] - path[i - 1][1], path[i][0] - path[i - 1][0]);
    sum += wrap(b - a);
  }
  return Math.abs(sum);
}
