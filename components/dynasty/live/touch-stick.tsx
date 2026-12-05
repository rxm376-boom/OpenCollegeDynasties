import type { CSSProperties } from 'react';

export type StickPosition = { x: number; y: number; dx: number; dy: number };

export function TouchStick({ at }: { at: StickPosition | null }) {
  return (
    <span
      className={'live-touch-stick' + (at ? ' is-floating' : '')}
      aria-hidden
      style={
        at
          ? ({
              left: at.x,
              top: at.y,
              '--stick-x': `${at.dx}px`,
              '--stick-y': `${at.dy}px`,
            } as CSSProperties)
          : undefined
      }
    />
  );
}
