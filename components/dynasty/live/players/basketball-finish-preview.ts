import * as THREE from 'three';
import { RIM_HEIGHT } from '../../../../lib/dynasty/live/hoops';

type Finish = { hand: string; move: string; release: number; secure: number };
const up = new THREE.Vector3(0, 1, 0);
const ballRadius = 0.12;

/** The preview shows the recorded gather and the ball crossing a regulation-height rim. */
export class BasketballFinishPreview {
  readonly group = new THREE.Group();
  private readonly ball = new THREE.Mesh(
    new THREE.SphereGeometry(ballRadius, 24, 16),
    new THREE.MeshStandardMaterial({ color: 0xc0662f, roughness: 0.88 }),
  );
  private readonly rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.229, 0.009, 8, 56),
    new THREE.MeshStandardMaterial({ color: 0xcb572c, roughness: 0.5 }),
  );
  private readonly left: THREE.Object3D;
  private readonly right: THREE.Object3D;
  private readonly release = new THREE.Vector3();
  private readonly catchPoint = new THREE.Vector3();
  private correction = 0;

  constructor(model: THREE.Object3D) {
    const prefix = 'basketball_player_Hips_';
    this.left = model.getObjectByName(prefix + 'LHandBallSnap')!;
    this.right = model.getObjectByName(prefix + 'RHandBallSnap')!;
    this.rim.rotation.x = Math.PI / 2;
    this.group.add(this.rim, this.ball);
    this.group.visible = false;
  }
  private socket(hand: string, yaw: number) {
    const p = (hand === 'left' ? this.left : this.right).getWorldPosition(new THREE.Vector3());
    if (hand === 'both') p.lerp(this.left.getWorldPosition(new THREE.Vector3()), 0.5);
    return p.applyAxisAngle(up, -yaw);
  }
  prepare(finish: Finish, yaw: number) {
    this.release.copy(this.socket(finish.hand, yaw));
    const dunk = finish.move.startsWith('dunk');
    this.correction = dunk
      ? THREE.MathUtils.clamp(RIM_HEIGHT + ballRadius - this.release.y, -0.26, 0.26)
      : 0;
    this.release.y += this.correction;
    this.rim.position.set(this.release.x + (dunk ? 0.04 : 0.58), RIM_HEIGHT, this.release.z);
  }
  captureCatch(yaw: number) {
    this.catchPoint.copy(this.socket('both', yaw));
  }
  extraLift(lift: number, releaseLift: number) {
    return this.correction * THREE.MathUtils.smoothstep(lift, 0, Math.max(0.01, releaseLift));
  }
  draw(finish: Finish, seconds: number, yaw: number) {
    this.group.visible = true;
    this.group.rotation.y = yaw;
    const dunk = finish.move.startsWith('dunk');
    const flight = (seconds - finish.release) / (dunk ? 0.16 : 0.38);
    this.ball.visible = flight < 2;
    if (!this.ball.visible) return;
    if (seconds < finish.secure) {
      const t = THREE.MathUtils.clamp(seconds / finish.secure, 0, 1);
      // A teammate's lob travels into the hands. A putback is gathered as it falls off the rim.
      this.ball.position.copy(this.catchPoint);
      if (dunk) {
        this.ball.position.x -= (1 - t) * 1.32;
        this.ball.position.y += (1 - t) * (0.38 + 1.45 * t);
      } else {
        this.ball.position.lerpVectors(this.rim.position, this.catchPoint, t);
        this.ball.position.y += (1 - t) * (0.38 + 0.82 * t);
      }
    } else if (flight < 0) {
      const transfer = THREE.MathUtils.smoothstep(seconds, finish.secure, finish.release * 0.85);
      this.ball.position
        .copy(this.socket('both', yaw))
        .lerp(this.socket(finish.hand, yaw), transfer);
    } else {
      const t = Math.min(1, flight);
      this.ball.position.lerpVectors(this.release, this.rim.position, t);
      this.ball.position.y +=
        (dunk ? 0.02 : 0.46) * 4 * t * (1 - t) - Math.max(0, flight - 1) * 0.7;
    }
  }
  dispose() {
    this.group.removeFromParent();
    for (const mesh of [this.ball, this.rim]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
