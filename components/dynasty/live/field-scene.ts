// The live field in 3D: the home school's own stadium from the venue builder, the players the
// engine's frames place, and what the person needs on the grass: the ring under their player,
// the line of scrimmage and the line to gain, a receiver's route before the snap, the kick's aim
// arc, the ball's trail after a strike, a flag where one was thrown. It draws what it is told
// and decides nothing; the camera's pose comes from the rig (lib/dynasty/live/football-camera.ts).
// Everything is in field yards. The stadium is built in meters and scaled to match the field.
import * as THREE from 'three';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { buildStadium } from '../campus/stadium';
import { buildGround } from '../campus/buildings';
import type { CampusSpec } from '../campus/spec';
import type { Brand } from '../campus/textures';
import { FootballOfficials, FootballPlayers } from './players/football-characters';
import { COIN_FLIGHT_SECONDS, COIN_RELEASE_SECONDS } from './football-pregame';
import type { TouchdownMark } from './football-touchdown';
import { MotionBlurPass } from './motion-blur-pass';
import type { GraphicsController } from './graphics-quality';
import type { RenderFps } from './render-fps';
import { RENDER_DEFAULTS, type RenderSettings } from './render-settings';
import type { FootballFootHistory } from './players/football-footwork';
import type {
  FootballGripHistory,
  FootballOfficialHistory,
} from '../../../lib/dynasty/live/football-reel';
import type { Frame, SnapSetup } from '../../../lib/dynasty/live/football';
import type { Pose } from '../../../lib/dynasty/live/football-camera';
import { CROSSBAR, GRAVITY } from '../../../lib/dynasty/live/football-contest';
import { FIELD } from '../../../lib/dynasty/broadcast';

const YD = 0.9144;
const TRAIL_SAMPLES = 9,
  TRAIL_SECONDS = 0.26;
/** The kick's grade as the trail's color. */
export const GRADE_COLOR = {
  perfect: '#f2c230',
  good: '#ffffff',
  hook: '#e5483b',
  slice: '#e5483b',
  short: '#9aa1a9',
} as const;

export type Quality = 'high' | 'medium' | 'low';
export type FieldDiagnostics = RenderSettings & {
  shadows: boolean;
  groundShadows: boolean;
  meshBatching: boolean;
  sharedPlayerDraws: boolean;
  characterCulling: boolean;
  simplerMaterials: boolean;
  lightweightLighting: boolean;
};

export function footballRenderDefaults(quality: Quality): FieldDiagnostics {
  return {
    ...RENDER_DEFAULTS,
    samples: quality === 'low' ? 0 : RENDER_DEFAULTS.samples,
    shadows: false,
    groundShadows: false,
    meshBatching: true,
    sharedPlayerDraws: true,
    characterCulling: true,
    simplerMaterials: false,
    lightweightLighting: false,
  };
}

function contactShadows() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 32;
  const context = tile.getContext('2d')!;
  const fade = context.createRadialGradient(16, 16, 0, 16, 16, 16);
  fade.addColorStop(0, 'rgba(0, 0, 0, 0.40)');
  fade.addColorStop(0.52, 'rgba(0, 0, 0, 0.23)');
  fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = fade;
  context.fillRect(0, 0, 32, 32);
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(tile),
    transparent: true,
    depthWrite: false,
  });
  const shape = new THREE.PlaneGeometry(2.05, 1.65).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(shape, material, 22);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

/** Depth of field: how fast the picture goes soft away from the focus (per yard) and its most,
 *  as shares of the frame. */
const DOF_APERTURE = 0.0025,
  DOF_MAX = 0.025;

/** What the scene draws on the grass and around the person's player this frame. */
export type Marks = {
  me: number;
  /** The person's team color for the ring and the outline. */
  color: string;
  /** The option's read defender, ringed, or -1. */
  key: number;
  /** A replay or a moment shows no ring. */
  ring: boolean;
  /** Depth of field on the subject this far from the camera, in yards (dead balls, moments and
   *  replays). */
  focus?: number;
  /** Motion blur, for slow motion. */
  blur?: boolean;
  pregame?: { players: readonly boolean[]; coinSeconds?: number };
  touchdown?: TouchdownMark;
};

type FieldShot = [
  Frame,
  Frame,
  number,
  Pose,
  Marks,
  FootballFootHistory | undefined,
  FootballOfficialHistory | undefined,
  FootballGripHistory | undefined,
];

export class FieldScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 2400);
  private players: FootballPlayers;
  private officials: FootballOfficials;
  private readonly coin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.043, 0.043, 0.012, 24),
    new THREE.MeshStandardMaterial({ color: '#e9c269', metalness: 0.42, roughness: 0.44 }),
  );
  private ring: THREE.Mesh;
  private keyRing: THREE.Mesh;
  private los: THREE.Mesh;
  private gain: THREE.Mesh;
  private arc: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial> | null = null;
  private arcKey = '';
  private routes = new THREE.Group();
  private routesKey = '';
  private trail: THREE.Line;
  private trailPoints = new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 3), 3);
  private flag: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  private contacts: THREE.InstancedMesh;
  private contactMatrix = new THREE.Matrix4();
  private readonly clipMatrix = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private width = 1;
  private height = 1;
  private dpr = 1;
  private stadium?: ReturnType<typeof buildStadium>;
  private diagnostics: FieldDiagnostics;
  private comparing = false;
  private lastShot?: FieldShot;
  /** The passes for depth of field and motion blur. */
  private post: { composer: EffectComposer; bokeh: BokehPass; blur: MotionBlurPass };
  /** The depth of field's strength now, eased toward what the shot asks for. */
  private dof = 0;
  private lastCam = new THREE.Vector3(Infinity, 0, 0);
  private clock = 0;
  private lineupSetup: SnapSetup | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    spec: CampusSpec | null,
    brand: Brand | null,
    private quality: Quality,
    private readonly fps?: RenderFps,
    private readonly graphics?: GraphicsController,
  ) {
    this.diagnostics = footballRenderDefaults(quality);
    const r = new THREE.WebGLRenderer({
      canvas,
      antialias: quality !== 'low',
      powerPreference: 'high-performance',
    });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.66;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = this.diagnostics.shadows;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = r;
    const sc = this.scene;
    // a clear afternoon: the sky, the sun low enough to throw long shadows across the field
    const sky = new Sky();
    sky.scale.setScalar(2000);
    const u = sky.material.uniforms;
    u.turbidity.value = 3;
    u.rayleigh.value = 1.1;
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.8;
    const sunDir = new THREE.Vector3().setFromSphericalCoords(
      1,
      Math.PI / 2 - THREE.MathUtils.degToRad(38),
      THREE.MathUtils.degToRad(212),
    );
    u.sunPosition.value.copy(sunDir);
    sc.add(sky);
    sc.fog = new THREE.Fog('#b5c3cf', 500, 2200);
    this.sun = new THREE.DirectionalLight('#ffe6c4', 4.2);
    this.sun.castShadow = this.diagnostics.shadows;
    const map = quality === 'high' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(map, map);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.4;
    this.sun.position.set(-120, 220, -150);
    sc.add(this.sun, this.sun.target);
    sc.add(new THREE.HemisphereLight('#c3d6f2', '#4d4434', 0.9));
    // the home stadium, in yards
    const venue = new THREE.Group();
    venue.scale.setScalar(1 / YD);
    if (spec?.stadium && brand) {
      this.stadium = buildStadium(spec, brand, { crowdCards: true });
      venue.add(this.stadium.group);
    }
    venue.add(buildGround(3000));
    sc.add(venue);

    this.players = new FootballPlayers({
      perMeter: 1 / YD,
      colors: Array.from({ length: 22 }, () => '#888888'),
      ball: { radius: 0.13, stretch: 1.6, color: '#7a3b1c' },
      heights: Array.from({ length: 22 }, () => 2.05),
    });
    this.players.setMaterials(
      this.diagnostics.simplerMaterials,
      this.diagnostics.lightweightLighting,
    );
    sc.add(this.players.group);
    this.contacts = contactShadows();
    this.contacts.visible = this.diagnostics.groundShadows;
    sc.add(this.contacts);
    this.officials = new FootballOfficials(1 / YD, 1.95);
    this.coin.name = 'football-toss-coin';
    this.coin.visible = false;
    sc.add(this.officials.group, this.coin);

    const flat = (inner: number, outer: number, color: string, opacity: number) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
      );
      m.renderOrder = 2;
      return m;
    };
    this.ring = flat(0.62, 0.86, '#ffffff', 0.95);
    this.keyRing = flat(0.6, 0.74, '#ffffff', 0.85);
    // painted lines: the line of scrimmage and the line to gain
    const line = (color: string) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(0.28, FIELD.width).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
      );
      m.position.y = 0.05;
      m.renderOrder = 1;
      return m;
    };
    this.los = line('#3d7cf2');
    this.gain = line('#f5d000');
    this.trail = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }),
    );
    this.trail.geometry.setAttribute('position', this.trailPoints);
    this.trail.frustumCulled = false;
    this.flag = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.08, 0.35),
      new THREE.MeshStandardMaterial({ color: '#f5d000', roughness: 0.7 }),
    );
    this.flag.visible = false;
    sc.add(this.ring, this.keyRing, this.los, this.gain, this.routes, this.trail, this.flag);
    // the passes draw into a multisampled target (the renderer's own antialias does not reach
    // them), except on the low tier
    const composer = new EffectComposer(
      r,
      new THREE.WebGLRenderTarget(1, 1, {
        samples: this.diagnostics.samples,
        type: THREE.HalfFloatType,
      }),
    );
    composer.addPass(new RenderPass(this.scene, this.camera));
    const bokeh = new BokehPass(this.scene, this.camera, {
      focus: 10,
      aperture: DOF_APERTURE,
      maxblur: 0,
    });
    bokeh.enabled = false;
    composer.addPass(bokeh);
    const blur = new MotionBlurPass();
    blur.enabled = false;
    composer.addPass(blur);
    composer.addPass(new OutputPass());
    this.post = { composer, bokeh, blur };
  }

  resize(w: number, h: number, dpr: number) {
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.resizeBuffers();
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private resizeBuffers() {
    const cap = this.quality === 'high' ? 2 : this.quality === 'medium' ? 1.5 : 1;
    const ratio = (Math.min(this.dpr, cap) * this.diagnostics.renderScale) / 100;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.post.composer.setPixelRatio(ratio);
    this.post.composer.setSize(this.width, this.height);
  }

  setDiagnostics(settings: FieldDiagnostics, comparing = true) {
    const previous = this.diagnostics;
    this.diagnostics = settings;
    this.comparing = comparing;
    if (settings.samples !== previous.samples) {
      const target = this.post.composer.renderTarget1.clone();
      target.samples = settings.samples;
      this.post.composer.reset(target);
    }
    if (settings.renderScale !== previous.renderScale) this.resizeBuffers();
    this.sun.castShadow = this.renderer.shadowMap.enabled = settings.shadows;
    this.players.group.visible = this.officials.group.visible = settings.models;
    if (settings.meshBatching !== previous.meshBatching) {
      this.players.setBatched(settings.meshBatching);
      this.officials.setBatched(settings.meshBatching);
    }
    if (
      settings.lightweightLighting !== previous.lightweightLighting ||
      settings.simplerMaterials !== previous.simplerMaterials
    ) {
      this.players.setMaterials(settings.simplerMaterials, settings.lightweightLighting);
    }
    if (settings.lightweightLighting !== previous.lightweightLighting)
      this.officials.setLighting(settings.lightweightLighting);
    this.contacts.visible =
      settings.groundShadows && !settings.shadows && settings.models && settings.arena;
    if (this.stadium) {
      const { group, seating, spectators } = this.stadium;
      for (const part of group.children)
        part.visible =
          part === spectators
            ? settings.crowd
            : settings.arena && (part !== seating || settings.seats);
    }
  }
  get aspect() {
    return this.width / Math.max(1, this.height);
  }

  /** Jersey colors for a snap: the offense (or kicking team) in slots 0 to 10. */
  colors(offense: string, defense: string) {
    this.players.recolor([
      ...Array.from({ length: 11 }, () => offense),
      ...Array.from({ length: 11 }, () => defense),
    ]);
  }

  profiles(players: Parameters<FootballPlayers['profiles']>[0]) {
    this.players.profiles(players);
  }

  /** Use the same athlete heights and builds in live play and its replay. */
  lineup(setup: SnapSetup) {
    if (this.lineupSetup === setup) return;
    this.lineupSetup = setup;
    this.profiles(
      [setup.offense, setup.defense].flatMap((school) =>
        setup.lineups[school].map(({ athlete }) => ({
          id: athlete.id,
          name: athlete.name,
          appearance: athlete.appearance,
          school,
        })),
      ),
    );
    const players = [...setup.lineups[setup.offense], ...setup.lineups[setup.defense]];
    const heights = players.map(({ athlete }) => (athlete.height ?? 74) / 36);
    const builds = players.map(({ athlete }, i) => {
      const weightAt74Inches = (athlete.weight ?? 225) * (74 / 36 / heights[i]) ** 2;
      return THREE.MathUtils.clamp(
        (weightAt74Inches - 225) / (weightAt74Inches < 225 ? 55 : 85),
        -1,
        1,
      );
    });
    this.players.setBuilds(heights, builds);
  }

  /** A new snap: clear what the last one left on the field. */
  reset() {
    this.trail.visible = false;
    this.flag.visible = false;
    this.routesKey = '';
    this.routes.clear();
  }
  /** No flag on the grass (a replay before it was thrown). */
  hideFlag() {
    this.flag.visible = false;
  }
  /** A flag on the grass where it was thrown. */
  throwFlag(x: number, z: number) {
    this.flag.position.set(x, 0.04, z);
    this.flag.visible = true;
  }

  /** Draws the field between two frames from the camera's pose. */
  draw(
    before: Frame,
    now: Frame,
    k: number,
    pose: Pose,
    marks: Marks,
    history?: FootballFootHistory,
    officialHistory?: FootballOfficialHistory,
    gripHistory?: FootballGripHistory,
    held = false,
  ) {
    if (!held) this.lastShot = [before, now, k, pose, marks, history, officialHistory, gripHistory];
    const start = this.fps?.time();
    const pregame = marks.pregame;
    if (this.diagnostics.pose) {
      this.players.draw(before, now, k, history, pregame?.players, marks.touchdown, gripHistory);
      this.officials.draw(
        before.officials,
        now.officials,
        k,
        THREE.MathUtils.lerp(before.tick, now.tick, k),
        pregame?.coinSeconds,
        officialHistory,
      );
    }
    const scene = this.fps?.part('pose', start);
    this.players.showGameBall(!pregame && (marks.touchdown?.carry ?? 0) >= 0);
    this.drawCoin(pregame?.coinSeconds);
    this.routes.visible = !pregame;
    if (pregame) this.flag.visible = false;
    if (this.contacts.visible) {
      for (let slot = 0; slot < this.contacts.count; slot++) {
        const { x, z } = this.players.body(slot).position;
        this.contacts.setMatrixAt(
          slot,
          pregame && !pregame.players[slot]
            ? this.contactMatrix.makeScale(0, 0, 0)
            : this.contactMatrix.makeTranslation(x, 0.035, z),
        );
      }
      this.contacts.instanceMatrix.needsUpdate = true;
    }
    const cam = this.camera;
    cam.position.set(pose.x, pose.y, pose.z);
    cam.lookAt(pose.tx, pose.ty, pose.tz);
    if (pose.shake) cam.rotateZ(pose.shake * 0.05);
    cam.fov = pose.fov;
    cam.updateProjectionMatrix();
    this.look(marks);
    const b = this.players.ballMesh.position;
    if (this.diagnostics.shadows) {
      const sc = this.sun.shadow.camera;
      this.sun.target.position.set(b.x, 0, b.z);
      this.sun.position.set(b.x - 120, 220, b.z - 150);
      sc.left = sc.bottom = -45;
      sc.right = sc.top = 45;
      sc.near = 50;
      sc.far = 600;
      sc.updateProjectionMatrix();
    }

    // lines on the grass: none on a kick but the line it goes from
    const kick = now.kind !== 'scrimmage' && now.kind !== 'two-point';
    this.los.position.x = now.scrimmage;
    this.los.visible = now.phase !== 'over';
    const goalToGo = Math.abs(now.toGain) >= FIELD.half - 0.01;
    this.gain.position.x = now.toGain;
    this.gain.visible = !kick && !goalToGo && now.phase !== 'over';

    // Keep the control ring visible when another player blocks the view.
    const me = marks.me >= 0 ? this.players.body(marks.me) : null;
    this.ring.visible = !!me && marks.ring;
    if (me && marks.ring) {
      this.ring.position.set(me.position.x, 0.06, me.position.z);
      const material = this.ring.material as THREE.MeshBasicMaterial;
      material.color.set(marks.color);
      material.depthTest = !this.playerOccluded(me, marks.me, now);
    }
    const key = marks.key >= 0 ? this.players.body(marks.key) : null;
    this.keyRing.visible = !!key && marks.ring;
    if (key) this.keyRing.position.set(key.position.x, 0.06, key.position.z);
    this.drawRoutes(now, marks.color);
    this.drawArc(now, marks.color);
    // A short flight trail is visible from either team and deterministic when a replay scrubs.
    const flight = now.ball;
    this.trail.visible = !pregame && flight.state === 'kick';
    if (this.trail.visible) {
      for (let i = 0; i < TRAIL_SAMPLES; i++) {
        const t = ((TRAIL_SAMPLES - 1 - i) / (TRAIL_SAMPLES - 1)) * TRAIL_SECONDS;
        this.trailPoints.setXYZ(
          i,
          b.x - flight.vx * t,
          Math.max(0.18, b.y - flight.vy * t - (GRAVITY / 2) * t * t),
          b.z - flight.vz * t,
        );
      }
      this.trailPoints.needsUpdate = true;
      (this.trail.material as THREE.LineBasicMaterial).color.set(
        flight.state === 'kick' && now.kick?.grade ? GRADE_COLOR[now.kick.grade] : '#ffffff',
      );
    }
    this.fps?.part('scene', scene);
  }

  private drawCoin(seconds?: number) {
    const coin = this.coin;
    if (seconds === undefined || !this.diagnostics.models) {
      coin.visible = false;
      return;
    }
    const airborne = seconds >= COIN_RELEASE_SECONDS;
    coin.visible = this.officials.coinPosition(coin.position, airborne);
    if (!airborne) {
      coin.rotation.set(Math.PI * 0.18, 0, 0);
      return;
    }
    const t = Math.min(1, (seconds - COIN_RELEASE_SECONDS) / COIN_FLIGHT_SECONDS);
    coin.position.x += 0.235 * t;
    coin.position.z -= 0.48 * t;
    coin.position.y = THREE.MathUtils.lerp(coin.position.y, 0.019, t) + 6.1 * t * (1 - t);
    coin.rotation.set(Math.PI * 0.18 * (1 - t) + Math.PI * 12 * t, t * 2, 0);
  }

  redrawHeld() {
    if (this.lastShot) this.draw(...this.lastShot, true);
    this.render();
  }

  private playerOccluded(me: THREE.Object3D, slot: number, frame: Frame) {
    const camera = this.camera.position;
    const ray = me.position.clone().setY(1).sub(camera);
    const distance = ray.length();
    ray.normalize();
    const offset = new THREE.Vector3();
    for (const player of frame.players) {
      if (player.slot === slot) continue;
      const body = this.players.body(player.slot);
      if (!body.visible) continue;
      offset.copy(body.position).y += player.down ? 0.25 : 1;
      offset.sub(camera);
      const along = offset.dot(ray);
      if (along <= 0.5 || along >= distance - 0.4) continue;
      if (offset.addScaledVector(ray, -along).lengthSq() < (player.down ? 0.35 : 0.8) ** 2)
        return true;
    }
    return false;
  }

  /** The person's route or job drawn on the grass before the snap; it fades once it runs. */
  private drawRoutes(now: Frame, color: string) {
    const key = now.phase === 'set' ? JSON.stringify(now.paths.map((p) => [p.slot, p.points])) : '';
    if (key === this.routesKey) {
      if (now.phase !== 'set')
        this.routes.children.forEach((c) => {
          const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
          m.opacity = Math.max(0, m.opacity - 0.02);
        });
      return;
    }
    if (now.phase !== 'set') return;
    this.routesKey = key;
    this.routes.clear();
    for (const p of now.paths) {
      if (p.points.length < 2) continue;
      const pts = p.points.map(([x, z]) => new THREE.Vector3(x, 0.07, z));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(8, pts.length * 12), 0.1, 6, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
      );
      tube.renderOrder = 3;
      this.routes.add(tube);
    }
  }

  /** The kick's aim: an arc from the ball to where it will land, as high as its hang. */
  private drawArc(now: Frame, color: string) {
    const k = now.kick;
    const show = !!k && (k.stage === 'aim' || k.stage === 'power' || k.stage === 'accuracy');
    if (!show) {
      if (this.arc) this.arc.visible = false;
      return;
    }
    const place = now.kind === 'field-goal' || now.kind === 'extra-point';
    const key = [k.aimX, k.aimZ, now.ball.x, now.ball.z].map((v) => v.toFixed(1)).join();
    if (key !== this.arcKey) {
      this.arcKey = key;
      if (this.arc) {
        this.scene.remove(this.arc);
        this.arc.geometry.dispose();
        this.arc.material.dispose();
      }
      const from = new THREE.Vector3(now.ball.x, 0.2, now.ball.z),
        to = new THREE.Vector3(k.aimX, place ? CROSSBAR : 0.2, k.aimZ),
        d = from.distanceTo(to),
        top = place ? Math.max(3, d * 0.17) : now.kind === 'punt' ? d * 0.42 : d * 0.32,
        pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const point = from.clone().lerp(to, t);
        point.y += 4 * top * t * (1 - t);
        pts.push(point);
      }
      this.arc = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.09, 6, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }),
      );
      this.scene.add(this.arc);
    }
    this.arc!.visible = true;
  }

  /** Depth of field and motion blur for this frame. */
  private look(marks: Marks) {
    const p = this.post,
      u = p.bokeh.uniforms as Record<string, { value: number }>,
      now = performance.now() / 1000,
      dt = this.clock ? Math.min(0.1, now - this.clock) : 0;
    // eased over about a fifth of a second, so the whistle doesn't snap the picture soft
    const want = marks.focus === undefined ? 0 : DOF_MAX;
    if (this.diagnostics.depthOfField) this.dof += (want - this.dof) * Math.min(1, dt * 10);
    else this.dof = 0;
    if (want === 0 && this.dof < DOF_MAX * 0.05) this.dof = 0;
    p.bokeh.enabled = this.dof > 0;
    u.maxblur.value = this.dof;
    if (marks.focus !== undefined) u.focus.value = marks.focus;
    // a cut or a jump of the camera starts the blur clean
    const cam = this.camera.position;
    const blur = this.diagnostics.replayTrails && !!marks.blur;
    if (blur && (!p.blur.enabled || cam.distanceTo(this.lastCam) > 3)) p.blur.reset();
    this.lastCam.copy(cam);
    p.blur.enabled = blur;
  }

  render() {
    if (this.graphics) {
      const quality = this.graphics.draw();
      if (!quality) return;
      const nativeSamples = this.quality === 'low' ? 0 : RENDER_DEFAULTS.samples;
      const samples = Math.min(quality.samples, nativeSamples);
      if (
        samples !== this.diagnostics.samples ||
        quality.renderScale !== this.diagnostics.renderScale
      )
        this.setDiagnostics(
          { ...this.diagnostics, ...quality, samples },
          samples !== nativeSamples,
        );
    }
    // In the shadow-map mode, a caster outside the view can still shade the field in view.
    const cut = this.diagnostics.characterCulling && !this.diagnostics.shadows;
    if (cut) {
      this.camera.updateMatrixWorld();
      this.frustum.setFromProjectionMatrix(
        this.clipMatrix.multiplyMatrices(
          this.camera.projectionMatrix,
          this.camera.matrixWorldInverse,
        ),
      );
    }
    this.players.cull(cut ? this.frustum : null);
    this.officials.cull(cut ? this.frustum : null);
    const p = this.post,
      now = performance.now() / 1000,
      dt = this.clock ? Math.min(0.1, now - this.clock) : 0;
    this.clock = now;
    // The stock depth and shadow passes use the individual rigs for their own skinning shaders.
    const share =
      this.diagnostics.sharedPlayerDraws &&
      this.diagnostics.meshBatching &&
      this.diagnostics.models &&
      !this.diagnostics.shadows &&
      !p.bokeh.enabled;
    this.players.shareDraws(share);
    this.officials.shareDraws(share);
    const draw = () => {
      if (this.comparing || p.bokeh.enabled || p.blur.enabled) p.composer.render(dt);
      else this.renderer.render(this.scene, this.camera);
    };
    if (this.fps) this.fps.draw(this.renderer, draw);
    else draw();
  }

  /** A field point on the screen, in CSS pixels from the canvas's top left. */
  project(x: number, y: number, z: number) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const behind = v.z > 1;
    return {
      x: ((v.x + 1) / 2) * this.width,
      y: ((1 - v.y) / 2) * this.height,
      inside: !behind && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1,
      behind,
    };
  }
  /** A slot's head on the screen. */
  head(slot: number) {
    const p = this.players.body(slot).position;
    return this.project(p.x, 2.6, p.z);
  }
  /** The closest eligible player to the tap, measured along his projected body. */
  pickReceiver(px: number, py: number, eligible: readonly number[]) {
    let best = -1;
    let nearest = 22;
    for (const slot of eligible) {
      const p = this.players.body(slot).position;
      const feet = this.project(p.x, 0, p.z);
      const head = this.head(slot);
      if (feet.behind || head.behind) continue;
      const dx = head.x - feet.x;
      const dy = head.y - feet.y;
      const lengthSquared = dx * dx + dy * dy;
      const t = THREE.MathUtils.clamp(
        ((px - feet.x) * dx + (py - feet.y) * dy) / (lengthSquared || 1),
        0,
        1,
      );
      const distance = Math.hypot(px - feet.x - t * dx, py - feet.y - t * dy);
      if (distance < nearest) {
        nearest = distance;
        best = slot;
      }
    }
    return best;
  }
  /** The slot drawn nearest a point on the screen, within reach of a thumb, or -1. */
  pick(px: number, py: number, from: number, to: number) {
    let best = -1,
      far = 44;
    for (let i = from; i < to; i++) {
      const p = this.players.body(i).position,
        q = this.project(p.x, 1, p.z);
      if (q.behind) continue;
      const d = Math.hypot(q.x - px, q.y - py);
      if (d < far) {
        far = d;
        best = i;
      }
    }
    return best;
  }

  dispose() {
    this.fps?.disposeGpu();
    this.players.dispose();
    this.officials.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) {
        for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose();
        x.dispose();
      }
    });
    for (const p of this.post.composer.passes) p.dispose();
    this.post.composer.dispose();
    this.renderer.dispose();
  }
}
