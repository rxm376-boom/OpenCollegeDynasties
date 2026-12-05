import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { PlayerPreviewProps } from './player-preview';
import { schoolColors } from '../../lib/dynasty/school-colors';
import {
  basketballTones,
  sameAppearance,
  type PlayerAppearance,
} from '../../lib/dynasty/player-appearance';
import type { BasketballStylePreview } from '../../lib/dynasty/hoops/player-styles';
import type { BasketballFinishBank } from './live/players/basketball-finish-bank';
import type { BasketballFinishPreview } from './live/players/basketball-finish-preview';
import type { basketballStyleMotion } from './live/players/basketball-players';
import { FramePoseMixer, modelBounds } from './live/players/frame-pose-mixer';
import {
  PlayerHeadLibrary,
  playerHeadSocket,
  footballSkinTint,
  fitFootballHairUnderHelmet,
} from './live/players/player-head';
import {
  footballBuildMorphs,
  footballSkinSurface,
  footballUniformTint,
  prepareFootballPlayerLayers,
} from './live/players/football-mesh-batches';
import { prepareFootballUniformTextures } from './live/players/football-uniform-textures';
import {
  bindJersey,
  loadJerseyDigits,
  cleanBasketballJersey,
  prepareFootballJerseyDigits,
} from './live/players/jersey-numbers';
import { JerseyLabels, jerseyPrint } from './live/players/jersey-labels';

type Options = Omit<PlayerPreviewProps, 'onCapture'>;
type PreviewState = 'loading' | 'ready' | 'error';
type Pose = Record<string, { translation?: number[]; rotation?: number[]; scale?: number[] }>;
const clamp = THREE.MathUtils.clamp;
const frontAngle = -0.08;

function disposeModel(model: THREE.Object3D) {
  const resources = new Set<{ dispose(): void }>();
  model.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    resources.add(mesh.geometry);
    if (mesh instanceof THREE.SkinnedMesh) resources.add(mesh.skeleton);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      resources.add(material);
      for (const value of Object.values(material))
        if (value instanceof THREE.Texture) resources.add(value);
    }
  });
  resources.forEach((r) => r.dispose());
}

function poseModel(model: THREE.Object3D, pose: Pose) {
  for (const [name, transform] of Object.entries(pose)) {
    const bone = model.getObjectByName(name);
    if (!bone) continue;
    if (transform.rotation) bone.quaternion.fromArray(transform.rotation).normalize();
    if (transform.translation) bone.position.fromArray(transform.translation);
    if (transform.scale) bone.scale.fromArray(transform.scale);
  }
  model.updateMatrixWorld(true);
}

export class PlayerPreviewScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 0.02, 20);
  private readonly pivot = new THREE.Group();
  private readonly print = jerseyPrint();
  private readonly labels = new JerseyLabels();
  private readonly uniform = new Set<THREE.MeshStandardMaterial>();
  private readonly skin = new Set<THREE.MeshStandardMaterial>();
  private readonly helmet: THREE.Mesh[] = [];
  private readonly shapes: { mesh: THREE.Mesh; lean: number; heavy: number }[] = [];
  private model?: THREE.Object3D;
  private library?: PlayerHeadLibrary;
  private socket?: ReturnType<typeof playerHeadSocket>;
  private head?: THREE.Group;
  private nape: { source: THREE.Mesh; clipped: THREE.Mesh }[] = [];
  private appliedLook?: PlayerAppearance;
  private baseHeight = 0;
  private facing = 0;
  private yaw = frontAngle;
  private readonly headBounds = new THREE.Box3();
  private headRequest = 0;
  private headAssetKey = '';
  private disposed = false;
  private ready = false;
  private frame = 0;
  private width = 1;
  private height = 1;
  private observer: ResizeObserver;
  private readonly abort = new AbortController();
  private labelKey = '';
  private styleRequest?: BasketballStylePreview;
  private styleMixer?: FramePoseMixer;
  private styleBank?: Promise<{
    motion: typeof basketballStyleMotion;
    clips: Map<string, THREE.AnimationClip>;
  }>;
  private finishBank?: BasketballFinishBank;
  private finishProps?: BasketballFinishPreview;
  private stylePlayback?: { motion: ReturnType<typeof basketballStyleMotion>; start: number };
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private opts: Options;

  constructor(
    private canvas: HTMLCanvasElement,
    opts: Options,
    private onState: (s: PreviewState) => void,
    private onStyleStatus: (message: string) => void,
  ) {
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
    this.renderer.setClearColor(0, 0);
    this.scene.add(this.pivot, new THREE.HemisphereLight(0xfff9f1, 0xa7b8d1, 1.75));
    for (const [color, power, x, y, z] of [
      [0xffefe0, 2.5, -3, 5, 5],
      [0xe4efff, 1.0, 3, 1.5, 4],
      [0xffe7c8, 2.2, 1, 4, -3],
    ]) {
      const light = new THREE.DirectionalLight(color, power);
      light.position.set(x, y, z);
      this.scene.add(light);
    }
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    void this.load().catch((error: unknown) => this.failed(error));
  }

  private failed(error: unknown) {
    if (this.disposed) return;
    this.ready = false;
    this.onState('error');
    console.warn('Could not display the player model', error);
  }

  private async load() {
    const { sport } = this.opts;
    const root = '/assets/players/' + sport + '/';
    const football = sport === 'football';
    const loader = new GLTFLoader();
    const [pose, digits, body] = await Promise.all([
      fetch(root + 'appearance/editor-pose.json', { signal: this.abort.signal }).then((r) => {
        if (!r.ok) throw Error('Standing pose unavailable');
        return r.json() as Promise<Pose>;
      }),
      loadJerseyDigits(),
      loader
        .loadAsync(root + 'models/' + (football ? 'body-variant-high.glb' : 'player-high.glb'))
        .then((g) => {
          // dispose also covers the case where another resource fails first
          if (this.disposed) disposeModel(g.scene);
          else this.model = g.scene;
          return g.scene;
        }),
    ]);
    if (this.disposed) return;
    body.traverse((node) => {
      if (node.userData.defaultVisible === false) node.visible = false;
    });
    this.library = new PlayerHeadLibrary(sport, football ? undefined : body);
    this.socket = playerHeadSocket(body, sport);
    if (!this.socket) throw Error('Missing head joint in player model');
    if (football) {
      prepareFootballUniformTextures(body);
      prepareFootballPlayerLayers(body, true);
      if (digits) prepareFootballJerseyDigits(body);
    }
    const cleaned = new Set<THREE.Texture>();
    body.traverseVisible((node) => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshStandardMaterial))
        return;
      const material = node.material;
      if (football ? /^longhairhelm/.test(material.name) : material.name === 'head') {
        node.visible = false;
        return;
      }
      if (football && /helm|binky|chinstrap|facemask|^tab$|^visor$|ShadeMask/i.test(material.name))
        this.helmet.push(node);
      const ink = football ? material.name === 'torso' : material.name === 'buni';
      if (football ? footballUniformTint.test(material.name) : ink) this.uniform.add(material);
      if (
        football ? footballSkinSurface.test(material.name) : ['arm', 'leg'].includes(material.name)
      )
        this.skin.add(material);
      if (ink && digits && !this.bound.has(material)) {
        if (!football && material.map && !cleaned.has(material.map)) {
          cleanBasketballJersey(material.map);
          cleaned.add(material.map);
        }
        bindJersey(material, {
          kind: sport,
          labels: this.labels.texture,
          digits,
          print: this.print,
        });
        this.bound.add(material);
      }
      const shapes = node.morphTargetDictionary;
      const lean = shapes?.[football ? footballBuildMorphs.thin : 'appearance_player_leanB_0'];
      const heavy = shapes?.[football ? footballBuildMorphs.heavy : 'appearance_player_thickB_0'];
      if (lean !== undefined && heavy !== undefined) this.shapes.push({ mesh: node, lean, heavy });
    });
    poseModel(body, pose);
    this.pivot.add(body);
    this.update(this.opts);
  }
  private readonly bound = new Set<THREE.Material>();

  update(opts: Options) {
    if (opts.closeup && !this.opts.closeup) this.yaw = frontAngle;
    this.opts = opts;
    if (!this.library || !this.socket || !this.model || this.disposed) return;
    const color = opts.school ? schoolColors(opts.school).primary : '#464e60';
    for (const m of this.uniform) m.color.set(color);
    for (const m of this.skin) {
      if (opts.sport === 'football') footballSkinTint(opts.appearance, m.color);
      else {
        const [r, g, b] = basketballTones[opts.appearance.tone];
        m.color.setRGB(r, g, b);
      }
    }
    const labelKey = JSON.stringify([opts.name, opts.school]);
    if (this.labelKey !== labelKey) {
      this.labelKey = labelKey;
      this.labels.add([{ id: labelKey, name: opts.name, school: opts.school ?? '' }]);
    }
    this.labels.set(this.print, labelKey, opts.number ?? 0);
    const football = opts.sport === 'football';
    const inches = opts.height || (football ? 74 : 78);
    const weight = (opts.weight || (football ? 225 : 205)) * ((football ? 74 : 78) / inches) ** 2;
    const build = football
      ? (weight - 225) / (weight < 225 ? 55 : 85)
      : (weight - 205) / (weight < 205 ? 45 : 55);
    for (const { mesh, lean, heavy } of this.shapes) {
      mesh.morphTargetInfluences![lean] = clamp(-build, 0, 1);
      mesh.morphTargetInfluences![heavy] = clamp(build, 0, 1);
    }
    if (this.baseHeight) this.pivot.scale.setScalar((inches * 0.0254) / this.baseHeight);
    const { face, hair, tone, baseTone, facialHair, facialHairColor } = opts.appearance;
    const key = [
      face,
      hair,
      football ? 3 : (baseTone ?? tone),
      facialHair ?? 0,
      facialHair ? (facialHairColor ?? 0) : 0,
    ].join('-');
    if (this.headAssetKey !== key) {
      this.headAssetKey = key;
      this.ready = false;
      this.onState('loading');
      const request = ++this.headRequest;
      void this.setHead(request).catch((error: unknown) => {
        if (request === this.headRequest) this.failed(error);
      });
    } else this.invalidate();
    if (this.ready && this.styleRequest !== opts.stylePreview) this.playStyle(opts.stylePreview);
  }

  private playStyle(request?: BasketballStylePreview) {
    this.styleRequest = request;
    this.stylePlayback = undefined;
    this.styleMixer?.pose([]);
    this.onStyleStatus(request ? 'Loading animation' : '');
    this.invalidate();
    if (!request) return;
    const finish = request.style === 'dunk' || request.style === 'layup';
    const bank = finish
      ? Promise.all([
          import('./live/players/basketball-players'),
          import('./live/players/basketball-finish-bank'),
          import('./live/players/basketball-finish-preview'),
        ]).then(
          async ([
            { basketballStyleMotion: motion },
            { BasketballFinishBank },
            { BasketballFinishPreview },
          ]) => {
            if (this.disposed) throw new Error('Preview closed');
            const bank = (this.finishBank ??= new BasketballFinishBank());
            await bank.load(request.choice);
            if (!this.disposed && this.styleRequest === request && !this.finishProps) {
              this.finishProps = new BasketballFinishPreview(this.model!);
              this.scene.add(this.finishProps.group);
            }
            return { motion, clips: bank.clips };
          },
        )
      : (this.styleBank ??= Promise.all([
          import('./live/players/basketball-players'),
          import('./live/players/basketball-binding').then(async ({ basketballRig }) => {
            const res = await fetch(basketballRig.clips, { signal: this.abort.signal });
            if (!res.ok) throw Error('Basketball animations unavailable');
            return new GLTFLoader().parseAsync(await res.arrayBuffer(), '');
          }),
        ]).then(([{ basketballStyleMotion: motion }, bank]) => ({
          motion,
          clips: new Map(bank.animations.map((clip) => [clip.name, clip])),
        })));
    void bank
      .then(({ motion, clips }) => {
        if (this.disposed || this.styleRequest !== request) return;
        this.styleMixer ??= new FramePoseMixer(this.model!);
        const playback = motion(request, clips);
        if (playback.finish && this.finishProps) {
          this.styleMixer.pose(playback.pose(playback.finish.release));
          this.pivot.position.y = playback.lift(playback.finish.release);
          this.scene.updateMatrixWorld(true);
          this.finishProps.prepare(playback.finish, this.pivot.rotation.y);
          if (playback.finish.secure > 0) {
            this.styleMixer.pose(playback.pose(playback.finish.secure));
            const lift = playback.lift(playback.finish.secure);
            this.pivot.position.y =
              lift + this.finishProps.extraLift(lift, playback.lift(playback.finish.release));
            this.scene.updateMatrixWorld(true);
            this.finishProps.captureCatch(this.pivot.rotation.y);
          }
        }
        this.stylePlayback = { motion: playback, start: performance.now() };
        this.onStyleStatus('');
        this.invalidate();
      })
      .catch(() => {
        if (this.styleBank === bank) this.styleBank = undefined;
        if (!this.disposed && this.styleRequest === request)
          this.onStyleStatus('Animation preview unavailable');
      });
  }

  private async setHead(request: number) {
    const library = this.library!;
    const look = this.opts.appearance;
    const head = await library.load(look);
    if (this.disposed || request !== this.headRequest) {
      library.release(head);
      return;
    }
    this.releaseHead();
    this.head = head;
    this.appliedLook = look;
    if (this.opts.sport === 'football') {
      for (const hair of head.children.slice()) {
        if (!(hair instanceof THREE.Mesh) || !hair.userData.hair) continue;
        const nape = hair.clone();
        nape.geometry = fitFootballHairUnderHelmet(hair.geometry.clone());
        nape.userData.underHelmet = true;
        this.nape.push({ source: hair, clipped: nape });
        head.add(nape);
      }
    }
    // Cache the rigid head bounds once; rotating the portrait should only transform eight corners.
    this.headBounds.setFromObject(head, true);
    head.matrix.copy(this.socket!.toJoint);
    head.matrixAutoUpdate = false;
    this.socket!.joint.add(head);
    if (!this.baseHeight) {
      const body = this.model!;
      const bounds = modelBounds(body),
        center = bounds.getCenter(new THREE.Vector3());
      this.baseHeight = bounds.max.y - bounds.min.y;
      if (!(this.baseHeight > 0)) throw Error('Empty player model');
      const forward = new THREE.Vector3(0, 0, 1).transformDirection(head.matrixWorld);
      this.facing = Math.atan2(forward.x, forward.z);
      body.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
    }
    this.ready = true;
    this.update(this.opts);
    this.render();
    this.onState('ready');
  }

  rotate(radians: number) {
    this.yaw += radians;
    this.invalidate();
  }

  private resize() {
    this.width = Math.max(1, this.canvas.clientWidth);
    this.height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setDrawingBufferSize(
      this.width,
      this.height,
      Math.min(window.devicePixelRatio || 1, 1.75),
    );
    this.invalidate();
  }
  private invalidate() {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private render(portrait = false) {
    if (!this.head || !this.ready || this.disposed) return;
    // Coalesce continuous inputs to a single geometry update per frame. Portrait capture
    // enters this same path synchronously, including when Save comes before the next RAF.
    if (
      !this.appliedLook ||
      (this.appliedLook !== this.opts.appearance &&
        !sameAppearance(this.appliedLook, this.opts.appearance))
    ) {
      this.library!.applyFeatures(this.head, this.opts.appearance);
      this.appliedLook = this.opts.appearance;
      for (const { source, clipped } of this.nape) {
        clipped.material = source.material;
        clipped.geometry.setAttribute('position', source.geometry.getAttribute('position'));
        clipped.geometry.setAttribute('normal', source.geometry.getAttribute('normal'));
      }
    }
    const playback = this.stylePlayback;
    let lift = 0;
    let headroom = 0;
    let finishTime: number | undefined;
    if (this.finishProps) this.finishProps.group.visible = false;
    if (portrait) this.styleMixer?.pose([]);
    else if (playback) {
      const { motion, start } = playback;
      const elapsed = (performance.now() - start) / 1000;
      const still = this.reduceMotion.matches;
      if (still || elapsed < motion.duration + 0.3) {
        const fade = still
          ? 1
          : Math.min(1, elapsed / 0.12, (motion.duration + 0.3 - elapsed) / 0.3);
        const seconds = still ? motion.duration / 2 : Math.min(motion.duration, elapsed);
        const pose = motion.pose(seconds);
        this.styleMixer?.pose(pose.map((part) => ({ ...part, weight: part.weight * fade })));
        lift = motion.lift(seconds) * fade;
        if (motion.finish && this.finishProps) {
          finishTime = seconds;
          lift += this.finishProps.extraLift(lift, motion.lift(motion.finish.release)) * fade;
        }
        const reach = this.baseHeight * this.pivot.scale.y * (motion.maxLift > 0 ? 0.25 : 0.1);
        headroom = (motion.maxLift + reach) * THREE.MathUtils.smoothstep(fade, 0, 1);
        if (!still) this.invalidate();
      } else {
        this.stylePlayback = undefined;
        this.styleMixer?.pose([]);
      }
    }
    const close = portrait || this.opts.closeup;
    this.helmet.forEach((mesh) => {
      mesh.visible = !close;
    });
    if (this.opts.sport === 'football')
      this.head.traverse((mesh) => {
        if (mesh.userData.hair) mesh.visible = mesh.userData.underHelmet ? !close : close;
      });
    this.pivot.position.y = lift;
    this.pivot.rotation.y = (portrait ? -0.045 : this.yaw) - this.facing;
    this.scene.updateMatrixWorld(true);
    if (finishTime !== undefined && playback?.motion.finish && this.finishProps)
      this.finishProps.draw(playback.motion.finish, finishTime, this.pivot.rotation.y);
    const aspect = portrait ? 1 : this.width / this.height;
    const target = new THREE.Vector3();
    let frameHeight: number;
    if (close) {
      const box = this.headBounds.clone().applyMatrix4(this.head.matrixWorld);
      box.getCenter(target);
      const skull = box.max.y - box.min.y;
      target.y -= skull * (portrait ? 0.1 : 0.14);
      frameHeight = skull * (portrait ? 1.32 : 1.48);
      if (!portrait) frameHeight = Math.max(frameHeight, (skull * 1.36) / aspect);
    } else {
      const stature = this.baseHeight * this.pivot.scale.y;
      frameHeight = Math.max(2.11, stature * 1.11, 0.97 / aspect) + headroom;
      target.y = stature * 0.51 + headroom / 2;
      if (finishTime !== undefined) {
        frameHeight = Math.max(frameHeight, 3.65, 2.7 / aspect);
        target.y = 1.72;
      }
    }
    this.camera.aspect = aspect;
    const distance = frameHeight / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.camera.position.set(
      target.x,
      target.y + distance * (close ? 0.018 : 0.014),
      target.z + distance,
    );
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  capture = () => {
    if (!this.ready || this.disposed) throw Error('Player appearance is still loading.');
    // Portraits travel with the athlete across teams and jersey changes.
    const schoolTile = this.print.value.z;
    const team = this.opts.school ? schoolColors(this.opts.school).primary : '#464e60';
    try {
      this.print.value.z = -1;
      for (const material of this.uniform) material.color.setHex(0x41434a);
      this.renderer.setDrawingBufferSize(224, 224, 1);
      this.render(true);
      for (const quality of [0.84, 0.7, 0.5]) {
        const uri = this.canvas.toDataURL('image/webp', quality);
        if (uri.startsWith('data:image/webp;base64,') && uri.length <= 24000) return uri;
      }
      throw Error('Could not capture the player portrait.');
    } finally {
      this.print.value.z = schoolTile;
      for (const material of this.uniform) material.color.set(team);
      this.resize();
      this.render();
    }
  };

  private releaseHead() {
    if (!this.head) return;
    for (const { clipped, source } of this.nape) {
      for (const name of ['position', 'normal']) {
        if (clipped.geometry.getAttribute(name) === source.geometry.getAttribute(name))
          clipped.geometry.deleteAttribute(name);
      }
      clipped.geometry.dispose();
    }
    this.nape.length = 0;
    this.head.removeFromParent();
    this.library?.release(this.head);
    this.head = undefined;
    this.appliedLook = undefined;
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.releaseHead();
    this.library?.dispose();
    this.styleMixer?.dispose();
    this.finishBank?.dispose();
    this.finishProps?.dispose();
    if (this.model) disposeModel(this.model);
    this.labels.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
