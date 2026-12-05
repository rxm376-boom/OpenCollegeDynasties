'use client';
// The phone's controls over the live field (docs/LIVE_GAME.md, phone). The left thumb gets a
// floating stick wherever it lands on the left 40% of the screen; past 85% of its reach is a
// sprint. The right thumb gets buttons for the current role and a Moves stick for the carrier.
// Swipe up from the ball to kick. Tap a receiver or their icon to throw to them.
import { useEffect, useRef, useState } from 'react';
import { Footprints, Trash2 } from 'lucide-react';
import type { Controls, Control, Role } from '../../../lib/dynasty/live/football-controls';
import { TouchStick, type StickPosition } from './touch-stick';

type Stick = {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  at: number;
  far: number;
} | null;

const PRIMARY: Partial<Record<Role, [string, Control]>> = {
  'presnap-offense': ['Snap', 'action'],
  passer: ['Scramble', 'sprint'],
  defender: ['Tackle', 'action'],
  lineman: ['Tackle', 'action'],
  returner: ['Fair Catch', 'fairCatch'],
  receiver: ['Catch', 'catch'],
};

const CARRIER_ACTIONS = [
  ['Spin', 'spin'],
  ['Stiff Arm', 'stiffArm'],
  ['Hurdle', 'hurdle'],
] as const;

export function TouchPad({
  controls,
  role,
  local,
  nearest,
  adjust,
  cycle,
  onPreview,
  tap,
}: {
  controls: Controls;
  role: Role;
  /** A pointer's spot in the pad's own box. */
  local: (e: React.PointerEvent) => [number, number];
  /** The screen direction to the nearest defender in front of the carrier, or null. */
  nearest: () => [number, number] | null;
  adjust: () => void;
  cycle: () => void;
  /** A kick swipe being made: the power it would give, or null when it ends. */
  onPreview: (power: number | null) => void;
  /** A short tap that was neither a stick nor a swipe, passed to the field. */
  tap: (x: number, y: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef<Stick>(null);
  const [thumb, setThumb] = useState<Stick>(null);
  const place = (at: Stick) => {
    stick.current = at;
    setThumb(at);
  };
  const swipe = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  const REACH = 60;
  const size = () => [box.current?.clientWidth || 1, box.current?.clientHeight || 1] as const;
  // the buttons held down, let go if their button goes away under the finger
  const held = useRef(new Set<Control>());
  // event times are on the same clock as performance.now()
  const press = (c: Control, e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    held.current.add(c);
    controls.press(c, e.timeStamp);
  };
  const release = (c: Control, e: React.PointerEvent) => {
    if (held.current.delete(c)) controls.release(c, e.timeStamp);
  };
  // a new role changes the buttons: whatever was held is let go
  useEffect(() => {
    const down = held.current;
    return () => {
      for (const c of down) controls.release(c, performance.now());
      down.clear();
    };
  }, [role, controls]);
  // the pad goes away at the whistle: the stick and sprint are let go too
  useEffect(() => () => controls.setStick(0, 0, false), [controls]);

  const down = (e: React.PointerEvent) => {
    const [x, y] = local(e),
      [w] = size();
    if (x < w * 0.4) {
      if (stick.current) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      place({ id: e.pointerId, x, y, dx: 0, dy: 0, at: e.timeStamp, far: 0 });
      return;
    }
    if (swipe.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    swipe.current = { id: e.pointerId, x, y, at: e.timeStamp };
    if (role === 'kick') onPreview(0);
  };
  const move = (e: React.PointerEvent) => {
    const [x, y] = local(e);
    const at = stick.current;
    if (at && e.pointerId === at.id) {
      let dx = x - at.x,
        dy = y - at.y;
      const m = Math.hypot(dx, dy);
      if (m > REACH) {
        dx = (dx / m) * REACH;
        dy = (dy / m) * REACH;
      }
      place({ ...at, dx, dy, far: Math.max(at.far, m) });
      controls.setStick(dx / REACH, -dy / REACH, m > REACH * 0.85);
      return;
    }
    const s = swipe.current;
    if (s?.id === e.pointerId && role === 'kick') {
      const [, h] = size();
      onPreview(Math.max(0, Math.min(1, (s.y - y) / (h * 0.45))));
    }
  };
  const up = (e: React.PointerEvent) => {
    const at = stick.current;
    if (at && e.pointerId === at.id) {
      place(null);
      controls.setStick(0, 0, false);
      if (at.far < 10 && e.timeStamp - at.at < 250) tap(at.x, at.y);
      return;
    }
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    swipe.current = null;
    const [x, y] = local(e),
      [, h] = size(),
      dx = x - s.x,
      dy = y - s.y,
      len = Math.hypot(dx, dy);
    if (len < 10 && e.timeStamp - s.at < 250 && role !== 'kick') return tap(s.x, s.y);
    if (role === 'kick') {
      onPreview(null);
      // a swipe up: its length is the power, how far off straight up the accuracy
      if (dy < -30)
        controls.strike(
          Math.min(1, -dy / (h * 0.45)),
          Math.atan2(dx, -dy) / ((30 * Math.PI) / 180),
        );
    }
  };
  const cancel = (e: React.PointerEvent) => {
    if (stick.current?.id === e.pointerId) {
      place(null);
      controls.setStick(0, 0, false);
    }
    if (swipe.current?.id === e.pointerId) {
      swipe.current = null;
      onPreview(null);
    }
  };

  const carrier = role === 'carrier';
  const big = PRIMARY[role];
  const small: [string, Control | (() => void)][] =
    role === 'presnap-offense' || role === 'presnap-defense'
      ? [
          ['Adjust', adjust],
          ['Switch', cycle],
        ]
      : role === 'defender'
        ? [
            ['Switch', 'switch'],
            ['Play Ball', 'catch'],
          ]
        : role === 'lineman'
          ? [
              ['Power', 'power'],
              ['Finesse', 'finesse'],
            ]
          : role === 'passer'
            ? [
                ['Throw Away', 'throwAway'],
                ['Pump Fake', 'pumpFake'],
              ]
            : role === 'receiver'
              ? [['Secure', 'secure']]
              : role === 'route'
                ? [['Call for It', 'callBall']]
                : [];
  return (
    <div
      ref={box}
      className="touch-pad"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      <TouchStick at={thumb} />
      <div
        className={`live-touch-actions ${carrier ? 'football-carrier-actions' : 'football-touch-actions'}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {carrier && (
          <>
            {CARRIER_ACTIONS.map(([label, control]) => (
              <button
                key={control}
                type="button"
                className="live-touch-action"
                onClick={() =>
                  controls.pulse(
                    control,
                    control === 'stiffArm' ? (nearest() ?? undefined) : undefined,
                  )
                }
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className="live-touch-action"
              onPointerDown={(e) => press('ball', e)}
              onPointerUp={(e) => release('ball', e)}
              onPointerCancel={(e) => release('ball', e)}
              onLostPointerCapture={(e) => release('ball', e)}
            >
              Protect
            </button>
            <CarrierMoveStick controls={controls} />
          </>
        )}
        {small.map(([label, what], i) =>
          typeof what === 'function' ? (
            <button
              key={label}
              type="button"
              className={`live-touch-action action-alt-${i + 1}`}
              onClick={what}
            >
              {label}
            </button>
          ) : (
            <button
              key={label}
              type="button"
              className={`live-touch-action action-alt-${i + 1}`}
              onPointerDown={(e) => press(what, e)}
              onPointerUp={(e) => release(what, e)}
              onPointerCancel={(e) => release(what, e)}
              onLostPointerCapture={(e) => release(what, e)}
            >
              {what === 'throwAway' && <Trash2 size={18} aria-hidden />}
              {label}
            </button>
          ),
        )}
        {big && (
          <button
            type="button"
            className="live-touch-action action-main"
            onPointerDown={(e) => press(big[1], e)}
            onPointerUp={(e) => release(big[1], e)}
            onPointerCancel={(e) => release(big[1], e)}
            onLostPointerCapture={(e) => release(big[1], e)}
          >
            {big[1] === 'sprint' && <Footprints size={20} aria-hidden />}
            {big[0]}
          </button>
        )}
      </div>
    </div>
  );
}

function CarrierMoveStick({ controls }: { controls: Controls }) {
  const from = useRef<{ id: number; x: number; y: number } | null>(null);
  const [thumb, setThumb] = useState<StickPosition | null>(null);
  const cancel = (e: React.PointerEvent) => {
    if (from.current?.id !== e.pointerId) return;
    from.current = null;
    setThumb(null);
  };

  return (
    <div
      className="football-carrier-moves"
      onPointerDown={(e) => {
        if (from.current || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const start = from.current;
        if (start?.id !== e.pointerId) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        const scale = Math.max(1, Math.hypot(dx, dy) / 28);
        setThumb({
          x: e.currentTarget.clientWidth / 2,
          y: e.currentTarget.clientHeight / 2,
          dx: dx / scale,
          dy: dy / scale,
        });
      }}
      onPointerUp={(e) => {
        const start = from.current;
        if (start?.id !== e.pointerId) return;
        cancel(e);
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (Math.hypot(dx, dy) < 24) return;
        if (Math.abs(dx) > Math.abs(dy)) controls.pulse('juke', [Math.sign(dx), 0]);
        else controls.pulse(dy < 0 ? 'truck' : 'slide');
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      <TouchStick at={thumb} />
      <span className="football-move-up">↑ Truck</span>
      <span className="football-move-left">← Juke</span>
      <span className="football-move-center">Moves</span>
      <span className="football-move-right">Juke →</span>
      <span className="football-move-down">↓ Slide</span>
    </div>
  );
}
