// The live basketball picture: the home school's arena (the venue builder's interior), the
// players drawn from engine frames, and the camera the director or the crew hands it. Crew shots
// and replays get depth of field and, in slow motion, motion blur; live play never does, so every
// player stays readable. It draws and decides nothing.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AfterimagePass } from 'three/examples/jsm/postprocessing/AfterimagePass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import type * as H from '../../../lib/dynasty/live/hoops';
import { project, sway, type Pose, type V3 } from '../../../lib/dynasty/live/view-camera';
import { buildArenaInterior } from '../campus/arena';
import type { CampusSpec } from '../campus/spec';
import type { Brand } from '../campus/textures';
import { BasketballPresentation, type CourtFrameHistory } from './basketball-presentation';
import { BasketballOfficials } from './players/basketball-officials';
import { BasketballPlayers, type BasketballBody } from './players/basketball-players';
import type { GraphicsController } from './graphics-quality';
import type { RenderFps } from './render-fps';
import { RENDER_DEFAULTS } from './render-settings';

export type Look = {
  /** Depth of field on this distance (crew shots and replays). */
  focus?: number;
  /** Motion blur, for slow motion. */
  blur?: boolean;
  /** The broadcast lineup runs standing poses on its own clock. */
  lineupTime?: number;
  /** The local player's slot during gameplay. */
  controlled?: number;
};

export const DEFAULT_DIAGNOSTICS = {
  ...RENDER_DEFAULTS,
  courtSheen: false,
  sharedPlayerDraws: true,
};

export type CourtDiagnostics = typeof DEFAULT_DIAGNOSTICS;

type Shot = {
  before: H.HoopsFrame;
  now: H.HoopsFrame;
  k: number;
  pose: Pose;
  look: Look;
  history?: CourtFrameHistory;
};

export class CourtView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.3, 700);
  private composer: EffectComposer;
  private bokeh: BokehPass;
  private after: AfterimagePass;
  private players: BasketballPlayers;
  private officials: BasketballOfficials;
  private readonly controlRing = new THREE.Group();
  private arena: ReturnType<typeof buildArenaInterior>;
  private courtFinish: { clearcoat: number; roughness: number; envMapIntensity: number };
  private diagnostics = DEFAULT_DIAGNOSTICS;
  private renderScale = DEFAULT_DIAGNOSTICS.renderScale;
  private samples = DEFAULT_DIAGNOSTICS.samples;
  private lastShot?: Shot;
  private readonly presentation = new BasketballPresentation((player, cursor) =>
    this.players.cutExitFoot(player, cursor),
  );
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget;
  private t = 0;
  private w = 1;
  private h = 1;
  private dpr = 1;

  constructor(
    canvas: HTMLCanvasElement,
    spec: CampusSpec,
    brand: Brand,
    colors: [string, string],
    heights: number[],
    private readonly fps?: RenderFps,
    private readonly graphics?: GraphicsController,
  ) {
    const r = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.85;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    this.players = new BasketballPlayers({
      perMeter: 1,
      colors: Array.from({ length: 10 }, (_, i) => colors[i < 5 ? 0 : 1]),
      heights,
      ball: { radius: 0.12, stretch: 1, color: '#d9661f' },
    });
    this.officials = new BasketballOfficials();
    this.scene.background = new THREE.Color('#07080a');
    this.pmrem = new THREE.PMREMGenerator(r);
    const room = new RoomEnvironment();
    this.env = this.pmrem.fromScene(room, 0.04);
    room.dispose();
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.32;
    const inside = (this.arena = buildArenaInterior(spec, brand, { broadcast: true }));
    const { clearcoat, roughness, envMapIntensity } = inside.court.material;
    this.courtFinish = { clearcoat, roughness, envMapIntensity };
    this.setCourtSheen(DEFAULT_DIAGNOSTICS.courtSheen);
    this.scene.add(inside.group);
    this.scene.add(new THREE.HemisphereLight('#d9dde6', '#3a3026', 0.45));
    const y = inside.ceilY - 4;
    for (const [x, z] of [
      [-16, 0],
      [16, 0],
      [0, -12],
      [0, 12],
    ]) {
      const s = new THREE.SpotLight('#fff3e2', 70, 0, Math.PI / 4, 1, 1.2);
      s.position.set(x, y, z);
      s.target.position.set(x * 0.4, 0, z * 0.4);
      this.scene.add(s, s.target);
    }
    this.scene.add(this.players.group);
    this.scene.add(this.officials.group);
    for (const [inner, outer, color, order] of [
      [0.5, 0.68, '#19170f', 1],
      [0.54, 0.64, '#d9b44a', 2],
    ] as const) {
      const band = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      band.renderOrder = order;
      this.controlRing.add(band);
    }
    this.controlRing.visible = false;
    this.scene.add(this.controlRing);
    // The 3D scene is antialiased in the composer's offscreen buffers.
    this.composer = new EffectComposer(
      r,
      new THREE.WebGLRenderTarget(1, 1, {
        samples: DEFAULT_DIAGNOSTICS.samples,
        type: THREE.HalfFloatType,
      }),
    );
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bokeh = new BokehPass(this.scene, this.camera, {
      focus: 10,
      aperture: 0.0006,
      maxblur: 0.008,
    });
    this.bokeh.enabled = false;
    this.composer.addPass(this.bokeh);
    this.after = new AfterimagePass(0.6);
    this.after.enabled = false;
    this.composer.addPass(this.after);
    this.composer.addPass(new OutputPass());
  }

  resize(w: number, h: number, dpr: number) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.resizeBuffers();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private resizeBuffers() {
    const ratio = (this.dpr * this.renderScale) / 100;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.w, this.h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.w, this.h);
  }

  get aspect() {
    return this.w / this.h;
  }
  get size() {
    return { w: this.w, h: this.h };
  }

  /** The ten on the floor's heights by slot, for a new stretch after subs. */
  lineup(heights: number[]) {
    this.players.setHeights(heights);
  }

  profiles(bodies: readonly BasketballBody[]) {
    this.players.profiles(bodies);
  }

  setDiagnostics(settings: CourtDiagnostics) {
    const previous = this.diagnostics;
    if (settings === previous) return;
    this.diagnostics = settings;
    if (!this.graphics) this.setRenderQuality(settings);
    if (settings.courtSheen !== previous.courtSheen) this.setCourtSheen(settings.courtSheen);
    for (const part of this.arena.group.children) {
      part.visible =
        part === this.arena.spectators
          ? settings.crowd
          : settings.arena && (part !== this.arena.seating || settings.seats);
    }
    this.players.group.visible = settings.models;
    this.officials.group.visible = settings.models;
  }

  private setRenderQuality({
    samples,
    renderScale,
  }: Pick<CourtDiagnostics, 'samples' | 'renderScale'>) {
    if (samples !== this.samples) {
      const target = this.composer.renderTarget1.clone();
      target.samples = this.samples = samples;
      this.composer.reset(target);
    }
    if (renderScale !== this.renderScale) {
      this.renderScale = renderScale;
      this.resizeBuffers();
    }
  }

  private setCourtSheen(enabled: boolean) {
    const material = this.arena.court.material;
    material.clearcoat = enabled ? this.courtFinish.clearcoat : 0;
    material.roughness = enabled ? this.courtFinish.roughness : 0.8;
    material.envMapIntensity = enabled ? this.courtFinish.envMapIntensity : 0.1;
    material.needsUpdate = true;
  }

  beginStretch(frame: H.HoopsFrame) {
    this.officials.beginStretch(frame.tick, frame.officials, frame.phase === 'free-throw');
  }

  get ready() {
    return this.players.ready.then(async (ready) => {
      if (ready) await this.officials.ready;
      return ready;
    });
  }

  get prepared() {
    return this.players.prepared && this.officials.prepared;
  }

  /** Draws between two frames, k of the way past `before`, from a pose. */
  draw(
    before: H.HoopsFrame,
    now: H.HoopsFrame,
    k: number,
    pose: Pose,
    look: Look,
    dt: number,
    history?: CourtFrameHistory,
  ) {
    if (!this.prepared) return;
    this.t += dt;
    if (this.graphics) {
      const quality = this.graphics.draw();
      if (!quality) return;
      this.setRenderQuality(quality);
    }
    this.lastShot = { before, now, k, pose, look, history };
    this.renderShot(this.lastShot, dt);
  }

  redrawHeld() {
    if (this.lastShot) this.renderShot(this.lastShot, 0);
  }

  private renderShot({ before, now, k, pose, look, history }: Shot, dt: number) {
    const start = this.fps?.time();
    if (this.diagnostics.pose) {
      const raw: CourtFrameHistory = (tick) => {
        if (tick === now.tick) return now;
        if (tick === before.tick) return before;
        return history?.(tick);
      };
      const a = this.presentation.read(before, raw);
      const b = this.presentation.read(now, raw);
      this.players.draw(
        a.frame,
        b.frame,
        k,
        (tick, slot) => {
          const frame = raw(tick);
          return frame && this.presentation.read(frame, raw).frame.players[slot];
        },
        look.lineupTime,
        !!(a.tip || b.tip),
        (tick) => raw(tick)?.ball,
      );
      const frame = k < 1 ? before : now;
      const inbound = frame.inbound?.official;
      const delivery = frame.freeThrow
        ? { slot: 0, feed: frame.freeThrow.official, handover: false }
        : inbound && { slot: inbound.slot, feed: inbound, handover: true };
      this.officials.draw(
        a.officials ?? before.officials,
        b.officials ?? now.officials,
        k,
        THREE.MathUtils.lerp(before.tick, now.tick, k),
        (tick, slot) => {
          const frame = raw(tick);
          if (frame) return (this.presentation.read(frame, raw).officials ?? frame.officials)[slot];
        },
        now.phase !== 'live' && !(a.tip || b.tip),
        delivery && { ...delivery, ball: this.players.ballMesh.position },
      );
    }
    const controlled = look.controlled ?? -1;
    this.controlRing.visible = controlled >= 0 && this.diagnostics.pose && now.phase !== 'over';
    if (this.controlRing.visible) {
      const { x, z } = this.players.body(controlled).position;
      this.controlRing.position.set(x, this.arena.court.position.y + 0.02, z);
    }
    const scene = this.fps?.part('pose', start);
    const lz = pose.look[2];
    let [lx, ly] = pose.look;
    if (pose.sway) {
      // a handheld operator's sway, turned into a small shift of the aim
      const [a, b] = sway(this.t, pose.sway),
        d = Math.hypot(lx - pose.pos[0], lz - pose.pos[2]);
      lx += Math.tan((a * Math.PI) / 180) * d * 0.3;
      ly += Math.tan((b * Math.PI) / 180) * d * 0.3;
    }
    this.camera.position.set(...pose.pos);
    this.camera.fov = pose.fov;
    this.camera.lookAt(lx, ly, lz);
    this.camera.updateProjectionMatrix();
    this.bokeh.enabled = this.diagnostics.depthOfField && look.focus !== undefined;
    if (look.focus !== undefined)
      (this.bokeh.uniforms as Record<string, { value: number }>).focus.value = look.focus;
    // The bokeh depth pass uses one override material, which lacks the instance bone shader.
    this.players.shareDraws(this.camera, this.diagnostics.sharedPlayerDraws && !this.bokeh.enabled);
    const trails = this.diagnostics.replayTrails && !!look.blur;
    if (trails && !this.after.enabled) this.freshTrails();
    this.after.enabled = trails;
    this.fps?.part('scene', scene);
    if (this.fps) this.fps.draw(this.renderer, () => this.composer.render(dt));
    else this.composer.render(dt);
  }

  /** Where a court point lands on the canvas, in CSS pixels, or null when it's behind. */
  toScreen(p: V3, pose: Pose) {
    const s = project(pose.pos, pose.look, pose.fov, this.aspect, p);
    if (!s.front) return null;
    return {
      x: ((s.x + 1) / 2) * this.w,
      y: ((1 - s.y) / 2) * this.h,
      on: Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1,
    };
  }

  /** A replay's motion trails start clean, never from the last replay's picture. */
  private freshTrails() {
    const at = this.composer.passes.indexOf(this.after),
      fresh = new AfterimagePass(0.6);
    this.composer.removePass(this.after);
    this.after.dispose();
    this.after = fresh;
    this.composer.insertPass(fresh, at);
  }

  dispose() {
    this.fps?.disposeGpu();
    this.players.dispose();
    this.officials.dispose();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of ([] as THREE.Material[]).concat(m.material ?? [])) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) textures.add(v);
        mat.dispose();
      }
    });
    for (const t of textures) t.dispose();
    this.env.dispose();
    this.pmrem.dispose();
    for (const p of this.composer.passes) p.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
