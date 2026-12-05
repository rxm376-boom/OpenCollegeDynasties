import * as THREE from 'three';
import {
  resolveAppearance,
  type PlayerAppearance,
} from '../../../../lib/dynasty/player-appearance';
import { PlayerHeadLibrary, playerHeadSocket } from './player-head';

/** A slot can represent several players over one game. Keep its head attached across body
 * instancing, substitutions, transparent close-ups and asynchronous asset loads. */
export class ActorHead {
  private readonly mount = new THREE.Group();
  private readonly socket: ReturnType<typeof playerHeadSocket>;
  private readonly materials = new Map<THREE.Material, THREE.Material>();
  private readonly fallbackVisibility: boolean[];
  private identity?: string;
  private saved?: PlayerAppearance;
  private revision = 0;
  private opacity = 1;
  private current?: THREE.Group;

  constructor(
    model: THREE.Object3D,
    private readonly root: THREE.Object3D,
    private readonly sport: 'basketball' | 'football',
    private readonly library: PlayerHeadLibrary,
    private readonly fallback: THREE.Mesh[] = [],
  ) {
    this.socket = playerHeadSocket(model, sport);
    this.fallbackVisibility = fallback.map((mesh) => mesh.visible);
    this.mount.name = sport + '-player-head';
    this.mount.matrixAutoUpdate = false;
    this.mount.visible = false;
    root.add(this.mount);
  }

  get ready() {
    return !!this.current;
  }

  /** Only the body surfaces enter the shared draw. The stock face covers initial loading
   * and stays on an individually drawn actor if an appearance asset cannot be loaded. */
  withoutFallback<T>(fn: () => T): T {
    const before = this.fallback.map((part) => part.visible);
    this.fallback.forEach((part) => {
      part.visible = false;
    });
    try {
      return fn();
    } finally {
      this.fallback.forEach((part, i) => {
        part.visible = before[i];
      });
    }
  }

  setIdentity(id: string, saved?: PlayerAppearance) {
    if (!this.socket || (this.identity === id && this.saved === saved)) return;
    this.identity = id;
    this.saved = saved;
    this.clear();
    const revision = ++this.revision;
    void this.library
      .load(resolveAppearance(this.sport, id, saved), this.sport === 'football')
      .then((head) => {
        if (revision !== this.revision) {
          this.library.release(head);
          return;
        }
        this.current = head;
        this.mount.add(head);
        this.fallback.forEach((mesh) => {
          mesh.visible = false;
        });
      })
      .catch((error: unknown) => {
        if (revision === this.revision) console.warn('Could not load player head', error);
      });
  }

  sync(visible: boolean, opacity = 1) {
    this.mount.visible = !!this.current && visible && opacity > 0;
    if (!this.mount.visible || !this.socket) return;
    const { joint, toJoint } = this.socket;
    joint.updateWorldMatrix(true, false);
    this.mount.matrix
      .copy(this.root.matrixWorld)
      .invert()
      .multiply(joint.matrixWorld)
      .multiply(toJoint);
    this.mount.matrixWorldNeedsUpdate = true;
    if (opacity === this.opacity) return;
    // Opaque players retain the shared stock materials until the camera first fades them.
    if (!this.materials.size) {
      const single = (material: THREE.Material) => {
        let local = this.materials.get(material);
        if (!local) {
          local = material.clone();
          // Three does not copy shader hooks. Keep the personalized eyes and complexion
          // when a camera fade gives this actor its own opacity material.
          local.onBeforeCompile = material.onBeforeCompile;
          local.customProgramCacheKey = material.customProgramCacheKey;
          this.materials.set(material, local);
        }
        return local;
      };
      this.current!.traverse((node) => {
        if (node instanceof THREE.Mesh)
          node.material = Array.isArray(node.material)
            ? node.material.map(single)
            : single(node.material);
      });
    }
    this.opacity = opacity;
    for (const [source, local] of this.materials) {
      const transparent = source.transparent || opacity < 1;
      if (local.transparent !== transparent) local.needsUpdate = true;
      local.transparent = transparent;
      local.opacity = opacity * source.opacity;
      local.depthWrite = source.depthWrite && opacity === 1;
    }
  }

  private clear() {
    if (this.current) {
      this.current.removeFromParent();
      this.library.release(this.current);
    }
    this.current = undefined;
    this.mount.visible = false;
    this.opacity = 1;
    this.fallback.forEach((part, i) => {
      part.visible = this.fallbackVisibility[i];
    });
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
  }

  dispose() {
    this.revision++;
    this.clear();
    this.mount.removeFromParent();
  }
}
