// The one interface both sports' scenes draw players through (docs/LIVE_GAME.md, Players and
// animation). The field (field-scene.ts) and the court (court-view.ts) only ever call these, so
// the rigged players swap in for the box players without either scene changing. Each sport's
// renderer binds the engine's moves to its own rig and clips (lib/dynasty/live/clips.ts); this
// interface names no bone and no clip.
import type * as THREE from 'three';
import type { BaseFrame, OfficialFrame } from '../../../../lib/dynasty/live/core';

export interface PlayerRenderer {
  /** Everything it draws: add it to the scene once. */
  readonly group: THREE.Group;
  /** Draws between two frames; k is how far past `before` the screen is (0 to 1). */
  draw<M extends string, S extends string>(
    before: BaseFrame<M, S>,
    now: BaseFrame<M, S>,
    k: number,
  ): void;
  /** How see-through each slot is drawn (1 solid): the camera fades a player between it and
   *  the play. */
  opacity(of: readonly number[]): void;
  /** Shows a slot through anything in front of it, in a color; -1 for none. */
  outline(slot: number, color: string): void;
  /** Each slot's jersey color, for a new snap or a new lineup. */
  recolor(colors: string[]): void;
  /** Each slot's height in the sport's unit, for a new lineup (a sub checks in at a slot). */
  setHeights(heights: number[]): void;
  /** Where a slot's player stands as drawn, for the ring under him, picking and his head. */
  body(slot: number): THREE.Object3D;
  /** The ball as drawn, for a trail and the camera. */
  readonly ballMesh: THREE.Object3D;
}

/** The officials, drawn the same way: their own body and clips (each sport's OFFICIAL_MOVES),
 *  from the frames' `officials`, through the same field or court. */
export interface OfficialRenderer {
  /** Everything it draws: add it to the scene once. */
  readonly group: THREE.Group;
  /** Draws between two ticks' officials; k is how far past `before` the screen is (0 to 1). */
  draw<M extends string>(
    before: readonly OfficialFrame<M>[],
    now: readonly OfficialFrame<M>[],
    k: number,
    tick: number,
  ): void;
}
