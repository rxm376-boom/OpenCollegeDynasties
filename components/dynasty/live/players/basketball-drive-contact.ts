import type { DriveReaction } from '../../../../lib/dynasty/live/hoops-contact';
import { smooth } from '../../../../lib/dynasty/live/pose-history';

export type DriveMove = 'absorb-bump' | 'body-up';
export const DRIVE_STEP_TICKS = 30;

export const isDriveMove = (move: string): move is DriveMove =>
  move === 'absorb-bump' || move === 'body-up';

/** Keep the authored brace through impact, then join the gait at its loaded foot. */
export function basketballDriveRecovery(
  move: DriveMove,
  cursor: number,
  [forward, right]: readonly [number, number],
  mirrored: boolean,
) {
  const travel = smooth((Math.hypot(forward, right) - 0.3) / 1.65);
  const straight = smooth((forward - Math.abs(right) * 0.95 - 0.15) / 0.85);
  const backward = smooth((-forward - Math.abs(right) * 0.75 - 0.2) / 0.7);
  const age = Math.max(0, cursor - 5);
  const recovering = travel * smooth(age / 8) * 0.85;
  // The defender has both feet set. Keep one entry phase as he backs off so small
  // lateral corrections cannot swap his leading foot mid-step.
  const leftLoaded = move === 'body-up' || !mirrored;
  const slideMirror = right < 0;
  return {
    recovering,
    forward: recovering * straight,
    backward: recovering * backward,
    sideways: recovering * (1 - straight - backward),
    // The measured forward cycle starts on the left and loads the right halfway through.
    runPhase: (leftLoaded ? 0.09 : 0.49) + age / DRIVE_STEP_TICKS,
    // A rightward slide starts on the left foot, and vice versa when mirrored.
    slidePhase: (leftLoaded !== slideMirror ? 0.08 : 0.68) + age / DRIVE_STEP_TICKS,
    backPhase: (leftLoaded ? 0.08 : 0.7) + age / DRIVE_STEP_TICKS,
    slideMirror,
  };
}

/** Pitch along the collision normal, in radians. A planted defender
 *  still feels the driver, but his collision response never moves his gameplay root. */
export function basketballDriveLean(move: DriveMove, cursor: number, hit: DriveReaction) {
  const load = Math.min(
    1,
    move === 'absorb-bump'
      ? (hit.stopped + hit.incoming * 0.45) / 3.1
      : (hit.stopped + hit.incoming * 0.7) / 3.1,
  );
  const brace = smooth(cursor / 2) * (1 - smooth((cursor - 2) / 3));
  const recoil = smooth((cursor - 2) / 3.2) * (1 - smooth((cursor - 5.2) / 6.2));
  return load * (0.08 * brace - (move === 'absorb-bump' ? 0.13 : 0.2) * recoil);
}
