// Motion blur for slow motion: each frame is blended with the frames before it, the way a slow
// shutter smears what moves (dark over light as much as light over dark), and decays at the same
// rate whatever the screen's refresh. A cut or a jump starts it clean.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export class MotionBlurPass extends Pass {
  /** How much of the frames before one sixtieth of a second ago is still in the picture. */
  keep: number;
  private fresh = true;
  private acc: THREE.WebGLRenderTarget;
  private prev: THREE.WebGLRenderTarget;
  private blend: THREE.ShaderMaterial;
  private copy: THREE.ShaderMaterial;
  private blendQuad: FullScreenQuad;
  private copyQuad: FullScreenQuad;

  constructor(keep = 0.55) {
    super();
    this.keep = keep;
    this.acc = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.prev = this.acc.clone();
    this.blend = new THREE.ShaderMaterial({
      uniforms: { tNew: { value: null }, tOld: { value: null }, keep: { value: 0 } },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D tNew;
        uniform sampler2D tOld;
        uniform float keep;
        varying vec2 vUv;
        void main() {
          gl_FragColor = mix(texture2D(tNew, vUv), texture2D(tOld, vUv), keep);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.copy = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(tDiffuse, vUv);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.blendQuad = new FullScreenQuad(this.blend);
    this.copyQuad = new FullScreenQuad(this.copy);
  }

  /** The next frame starts the blur clean (a cut, a new angle, a scrub). */
  reset() {
    this.fresh = true;
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
  ) {
    const u = this.blend.uniforms;
    u.tNew.value = readBuffer.texture;
    u.tOld.value = this.fresh ? readBuffer.texture : this.prev.texture;
    u.keep.value = this.fresh ? 0 : Math.pow(this.keep, Math.max(0, deltaTime) * 60);
    this.fresh = false;
    renderer.setRenderTarget(this.acc);
    this.blendQuad.render(renderer);
    this.copy.uniforms.tDiffuse.value = this.acc.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.copyQuad.render(renderer);
    [this.acc, this.prev] = [this.prev, this.acc];
  }

  setSize(width: number, height: number) {
    this.acc.setSize(width, height);
    this.prev.setSize(width, height);
    this.fresh = true;
  }

  dispose() {
    this.acc.dispose();
    this.prev.dispose();
    this.blend.dispose();
    this.copy.dispose();
    this.blendQuad.dispose();
    this.copyQuad.dispose();
  }
}
