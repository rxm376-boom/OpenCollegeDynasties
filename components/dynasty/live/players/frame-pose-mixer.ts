import * as THREE from 'three';

export type PoseSample = { clip: THREE.AnimationClip; seconds: number; weight: number };

/** Evaluates a pose at the clocks supplied by a worker frame. */
export class FramePoseMixer {
  private readonly mixer: THREE.AnimationMixer;
  private readonly sourceActions = new Map<THREE.AnimationClip, THREE.AnimationAction[]>();
  private playing: THREE.AnimationAction[] = [];

  constructor(private readonly model: THREE.Object3D) {
    this.mixer = new THREE.AnimationMixer(model);
  }

  pose(samples: readonly PoseSample[]) {
    const actions = new Map<THREE.AnimationAction, { seconds: number; weight: number }>();
    for (const { clip, seconds, weight } of samples) {
      if (weight <= 0) continue;
      let available = this.sourceActions.get(clip);
      if (!available) this.sourceActions.set(clip, (available = []));
      let action = available.find((a) => !actions.has(a));
      if (!action) {
        // The same stride can contribute at two phases during a transition.
        const take = available.length
          ? new THREE.AnimationClip(clip.name, clip.duration, clip.tracks)
          : clip;
        action = this.mixer.clipAction(take);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        available.push(action);
      }
      actions.set(action, { seconds, weight });
    }
    const next = [...actions.keys()];
    // The mixer's quaternion blend is order dependent. A seek must activate the same stack
    // as forward playback, including blends that overlap an internal clip transition.
    if (next.length !== this.playing.length || next.some((action, i) => action !== this.playing[i]))
      this.mixer.stopAllAction();
    for (const [action, { seconds, weight }] of actions) {
      action.play();
      action.enabled = true;
      action.paused = true;
      action.time = seconds;
      action.setEffectiveWeight(weight);
    }
    this.playing = next;
    this.mixer.update(0);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}

export function modelBounds(model: THREE.Object3D) {
  const box = new THREE.Box3();
  model.updateMatrixWorld(true);
  model.traverseVisible((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (node instanceof THREE.SkinnedMesh) {
      node.skeleton.update();
      node.computeBoundingBox();
      if (node.boundingBox) box.union(node.boundingBox.clone().applyMatrix4(node.matrixWorld));
    } else {
      node.geometry.computeBoundingBox();
      if (node.geometry.boundingBox)
        box.union(node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld));
    }
  });
  return box;
}
