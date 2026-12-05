// Box players: the live engines' frames drawn as plain boxes, on the field or the court, until
// the rigged players (docs/LIVE_GAME.md, Players and animation) swap in through the same
// interface (players/renderer.ts). It draws whatever the engine's frames say, between the tick
// before and the tick just played, and decides nothing.
import * as THREE from 'three';
import type { BallFrame, BaseFrame, PlayerFrame } from '../../../lib/dynasty/live/core';
import type { PlayerRenderer } from './players/renderer';

export type BoxStyle = {
  /** The sport's unit per meter: yards on the football field, meters on the court. */
  perMeter: number;
  /** Each slot's jersey color. */
  colors: string[];
  /** The ball's size and color, in the sport's unit. */
  ball: { radius: number; stretch: number; color: string };
  /** Heights of each slot, in the sport's unit. */
  heights: number[];
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function lerpAngle(a: number, b: number, k: number) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * k;
}

/** A rush move's lean forward, shoulder dip and height (a stand-in until the models). */
const RUSH_POSE: Record<string, [number, number, number]> = {
  'rush-bull': [0.6, 0, 0.82],
  'rush-club': [0.35, 0.35, 0.95],
  'rush-rip': [0.45, -0.4, 0.88],
  'rush-swim': [0.2, 0.15, 1.12],
  'rush-speed': [0.55, 0.25, 0.9],
  'rush-spin': [0.15, 0.6, 1],
};

export class BoxPlayers implements PlayerRenderer {
  readonly group = new THREE.Group();
  private bodies: THREE.Mesh[] = [];
  private ball: THREE.Mesh;
  private shadow: THREE.Mesh;
  /** The outlined slot's box, drawn over everything. */
  private ghost: THREE.Mesh;
  private ghostOf = -1;
  constructor(private style: BoxStyle) {
    this.style = { ...style, heights: [...style.heights] };
    const m = style.perMeter;
    style.colors.forEach((c, i) => {
      const h = style.heights[i];
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.62 * m, h, 0.42 * m).translate(0, h / 2, 0),
        new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }),
      );
      // a nose on the chest shows which way he faces
      const nose = new THREE.Mesh(
        new THREE.BoxGeometry(0.16 * m, 0.16 * m, 0.16 * m),
        new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.5 }),
      );
      nose.position.set(0.3 * m, h * 0.78, 0);
      body.add(nose);
      body.castShadow = true;
      this.bodies.push(body);
      this.group.add(body);
    });
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(style.ball.radius, 16, 12).scale(style.ball.stretch, 1, 1),
      new THREE.MeshStandardMaterial({ color: style.ball.color, roughness: 0.55 }),
    );
    this.ball.castShadow = true;
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(style.ball.radius * 1.3, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35 }),
    );
    this.ghost = new THREE.Mesh(
      new THREE.BoxGeometry(0.62 * m, 1, 0.42 * m).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthTest: false }),
    );
    this.ghost.renderOrder = 10;
    this.ghost.visible = false;
    this.group.add(this.ball, this.shadow, this.ghost);
  }

  /** Each slot's height, for a new lineup (a sub checks in at a slot). */
  setHeights(heights: number[]) {
    const m = this.style.perMeter;
    heights.forEach((h, i) => {
      const body = this.bodies[i];
      if (!body || this.style.heights[i] === h) return;
      this.style.heights[i] = h;
      body.geometry.dispose();
      body.geometry = new THREE.BoxGeometry(0.62 * m, h, 0.42 * m).translate(0, h / 2, 0);
      const nose = body.children[0];
      if (nose) nose.position.y = h * 0.78;
    });
  }
  /** Each slot's jersey color, for a new snap when the sides change. */
  recolor(colors: string[]) {
    colors.forEach((c, i) => {
      const m = this.bodies[i]?.material as THREE.MeshStandardMaterial | undefined;
      m?.color.set(c);
    });
  }
  /** The body drawn for a slot, to fade or outline. */
  body(slot: number): THREE.Object3D {
    return this.bodies[slot];
  }
  /** The ball's mesh, for a trail. */
  get ballMesh() {
    return this.ball;
  }

  /** Draws between two frames; k is how far past `before` the screen is (0 to 1). */
  draw<M extends string, S extends string>(
    before: BaseFrame<M, S>,
    now: BaseFrame<M, S>,
    k: number,
  ) {
    now.players.forEach((p, i) => {
      const a = before.players[i] ?? p;
      const body = this.bodies[i];
      body.position.set(lerp(a.x, p.x, k), lerp(a.y, p.y, k), lerp(a.z, p.z, k));
      // three.js turns positive angles from x toward -z, the field from x toward +z
      body.rotation.set(0, -lerpAngle(a.facing, p.facing, k), 0);
      this.pose(body, p);
    });
    this.drawBall(before.ball, now.ball, k);
    this.placeGhost();
  }

  /** Shows a slot through anything in front of it, in a color; -1 for none. */
  outline(slot: number, color: string) {
    this.ghostOf = this.bodies[slot] ? slot : -1;
    this.ghost.visible = this.ghostOf >= 0;
    (this.ghost.material as THREE.MeshBasicMaterial).color.set(color);
    this.placeGhost();
  }
  private placeGhost() {
    const body = this.bodies[this.ghostOf];
    if (!body) return;
    this.ghost.position.copy(body.position);
    this.ghost.rotation.copy(body.rotation);
    this.ghost.scale
      .copy(body.scale)
      .multiply(new THREE.Vector3(1, this.style.heights[this.ghostOf], 1));
  }

  /** How see-through each slot is drawn (1 solid): the camera fades a player between it and the
   *  play. */
  opacity(of: readonly number[]) {
    this.bodies.forEach((body, i) => {
      const o = of[i] ?? 1;
      for (const m of [body, ...(body.children as THREE.Mesh[])]) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.transparent = o < 1;
        mat.opacity = o;
        mat.depthWrite = o >= 1;
      }
    });
  }

  /** A crouch in a stance, a lean in a block or a tackle, flat on the ground when down. */
  private pose<M extends string>(body: THREE.Mesh, p: PlayerFrame<M> & { down?: boolean }) {
    const m = p.move as string;
    body.scale.set(1, 1, 1);
    body.rotation.z = 0;
    body.rotation.x = 0;
    if (p.down || m === 'on-ground' || m === 'on-floor') {
      body.rotation.z = -Math.PI / 2;
      return;
    }
    if (m.startsWith('stance') || m === 'triple-threat' || m === 'stance-defense' || m === 'slide')
      body.scale.y = 0.72;
    if (m.startsWith('block') || m.startsWith('tackle') || m.startsWith('tackled') || m === 'shed')
      body.rotation.z = -0.35;
    // each rush move reads from its shape: a bull low and driving, a speed rush bent at the
    // edge, a club or a rip dipping a shoulder, a swim tall over the top, a spin turning
    if (m.startsWith('rush-')) {
      const [lean, dip, tall] = RUSH_POSE[m] ?? [0.35, 0, 1];
      body.rotation.z = -lean;
      body.rotation.x = dip;
      body.scale.y = tall;
    }
  }

  protected showBall(visible: boolean) {
    this.ball.visible = visible;
    this.shadow.visible = visible;
  }

  protected offsetBall(offset: THREE.Vector3) {
    this.ball.position.add(offset);
    this.shadow.position.x = this.ball.position.x;
    this.shadow.position.z = this.ball.position.z;
  }

  private drawBall<S extends string>(a: BallFrame<S>, b: BallFrame<S>, k: number) {
    // never blend the ball across a segment change: show it where the new segment has it
    const t = a.segment === b.segment ? k : 1;
    this.ball.position.set(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));
    const v = Math.hypot(b.vx, b.vz);
    if (v > 0.5) this.ball.rotation.set(0, -Math.atan2(b.vz, b.vx), 0);
    this.shadow.position.set(this.ball.position.x, 0.02, this.ball.position.z);
  }
}
