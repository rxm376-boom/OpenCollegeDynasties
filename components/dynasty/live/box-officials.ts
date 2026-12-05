// Box officials: the frames' officials drawn as striped boxes until the rigged officials swap in
// through the same interface (players/renderer.ts OfficialRenderer). It draws whatever the
// frames say, between the tick before and the tick just played, and decides nothing.
import * as THREE from 'three';
import type { OfficialFrame } from '../../../lib/dynasty/live/core';
import type { OfficialRenderer } from './players/renderer';

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function lerpAngle(a: number, b: number, k: number) {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * k;
}

export class BoxOfficials implements OfficialRenderer {
  readonly group = new THREE.Group();
  private bodies: THREE.Mesh[] = [];
  private stripes: THREE.CanvasTexture;
  /** `perMeter`: the sport's unit per meter; `height`: an official's, in the sport's unit. */
  constructor(
    private perMeter: number,
    private height: number,
  ) {
    // the striped shirt: black and white, vertical
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 4;
    const g = c.getContext('2d')!;
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#111111' : '#f4f4f4';
      g.fillRect(i * 4, 0, 4, 4);
    }
    this.stripes = new THREE.CanvasTexture(c);
    this.stripes.magFilter = THREE.NearestFilter;
  }

  draw<M extends string>(
    before: readonly OfficialFrame<M>[],
    now: readonly OfficialFrame<M>[],
    k: number,
  ) {
    while (this.bodies.length < now.length) this.add();
    this.bodies.forEach((body, i) => {
      const o = now[i];
      body.visible = !!o;
      if (!o) return;
      const a = before[i] ?? o;
      body.position.set(lerp(a.x, o.x, k), 0, lerp(a.z, o.z, k));
      // three.js turns positive angles from x toward -z, the field from x toward +z
      body.rotation.set(0, -lerpAngle(a.facing, o.facing, k), 0);
    });
  }

  private add() {
    const m = this.perMeter,
      h = this.height;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.5 * m, h, 0.34 * m).translate(0, h / 2, 0),
      new THREE.MeshStandardMaterial({ map: this.stripes, roughness: 0.7 }),
    );
    body.castShadow = true;
    this.bodies.push(body);
    this.group.add(body);
  }
}
