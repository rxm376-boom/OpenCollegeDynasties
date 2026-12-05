// The three.js side of the broadcast: stadium, field, players, ball and cameras. It draws what
// a Track says for a given time and never decides outcomes. One InstancedMesh per body part
// keeps 22 players to a handful of draw calls; quality tiers trade shadows, bloom, crowd size,
// texture size and resolution for frame time.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FIELD, type Shot } from '../../../lib/dynasty/broadcast';
import { FPS, type Pose, type Track } from '../../../lib/dynasty/broadcast-motion';

export type Tier = 'high' | 'medium' | 'low';
export type CameraMode = 'broadcast' | 'skycam' | 'all22';
export type ReplayCam = 'endzone' | 'field' | 'skycam';
/** Scripted cameras for the open and close (see lib/dynasty/broadcast-show.ts). */
export type ShowCamera =
  | 'flyover'
  | 'crowd-home'
  | 'crowd-away'
  | 'team-home'
  | 'team-away'
  | 'midfield'
  | 'board'
  | 'pullout';
type Mode = CameraMode | ReplayCam | ShowCamera | 'beauty';
const SCRIPTED = new Set<Mode>([
  'beauty',
  'flyover',
  'crowd-home',
  'crowd-away',
  'team-home',
  'team-away',
  'midfield',
  'board',
  'pullout',
]);
const ease = (k: number) => {
  const x = Math.max(0, Math.min(1, k));
  return x * x * (3 - 2 * x);
};
export type Palette = { primary: string; secondary: string };
/** The home stadium's shape (venue.ts): upper deck levels per zone, the lower bowl's size, and
 * the zone closed for a build, whose seats stand empty. */
export type StadiumShape = {
  decks: Record<'south' | 'north' | 'east' | 'west', number>;
  rows: number;
  closed: 'south' | 'north' | 'east' | 'west' | null;
};
export type SceneTeams = {
  home: string;
  away: string;
  colors: Record<string, Palette>;
  abbr: Record<string, string>;
  homeLogo?: string;
  awayLogo?: string;
  /** The home school's stadium; a neutral site or the menus draw the standard one. */
  stadium?: StadiumShape;
};
/** The standard stadium: decks on both sidelines. */
const STANDARD: StadiumShape = {
  decks: { south: 1, north: 1, east: 0, west: 0 },
  rows: 26,
  closed: null,
};
type Settings = {
  pixelRatio: number;
  /** Most pixels drawn per frame: big screens lower their sharpness rather than their frame rate. */
  maxPixels: number;
  shadows: boolean;
  shadowSize: number;
  bloom: boolean;
  crowd: number;
  field: number;
};
const TIERS: Record<Tier, Settings> = {
  high: {
    pixelRatio: 2,
    maxPixels: 3.7e6,
    shadows: true,
    shadowSize: 2048,
    bloom: true,
    crowd: 1,
    field: 4096,
  },
  medium: {
    pixelRatio: 1.5,
    maxPixels: 2.1e6,
    shadows: true,
    shadowSize: 1024,
    bloom: false,
    crowd: 0.55,
    field: 2048,
  },
  low: {
    pixelRatio: 1,
    maxPixels: 1.1e6,
    shadows: false,
    shadowSize: 512,
    bloom: false,
    crowd: 0.25,
    field: 2048,
  },
};
const HALF_W = FIELD.width / 2;
const CONFETTI = 420;
/** Players are drawn a little larger than life so they read at broadcast distance. */
const PLAYER_SCALE = 1.12;
const color = (hex: string) => new THREE.Color(hex);
function luminance(hex: string) {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}
/** Jersey, pants and helmet colors for a team; home wears color, visitors wear white. */
function uniform(p: Palette, home: boolean) {
  const light = luminance(p.primary) > 0.7;
  const main = light ? p.secondary : p.primary,
    trim = light ? p.primary : p.secondary;
  return home
    ? { jersey: main, pants: luminance(trim) > 0.6 ? trim : '#e8e8e8', helmet: main, number: trim }
    : { jersey: '#f2f2f2', pants: luminance(trim) > 0.6 ? trim : main, helmet: main, number: main };
}

/** Builds the painted field as a canvas texture: stripes, lines, hashes, numbers and end zones. */
function fieldTexture(size: number, teams: SceneTeams, onUpdate: () => void) {
  const W = size,
    H = Math.round((size * FIELD.width) / 120),
    px = W / 120,
    canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const X = (yd: number) => (yd + 60) * px,
    Z = (yd: number) => (yd + HALF_W) * px;
  const paint = (logo?: HTMLImageElement) => {
    for (let i = 0; i < 24; i++) {
      g.fillStyle = i % 2 ? '#2d6a2c' : '#357a33';
      g.fillRect(X(-60 + i * 5), 0, 5 * px + 1, H);
    }
    // Grass grain, so the field reads as turf rather than flat paint up close.
    const rnd = mulberry(7);
    g.globalAlpha = 0.07;
    for (let i = 0; i < W * 1.4; i++) {
      g.fillStyle = rnd() < 0.5 ? '#0d2a0e' : '#7fbf6a';
      g.fillRect(rnd() * W, rnd() * H, px * 0.5, px * 0.12);
    }
    g.globalAlpha = 1;
    const home = teams.colors[teams.home] || { primary: '#333', secondary: '#ccc' };
    const ez = luminance(home.primary) > 0.7 ? home.secondary : home.primary,
      ink = luminance(ez) > 0.45 ? '#111111' : '#ffffff';
    for (const s of [-1, 1]) {
      g.fillStyle = ez;
      g.fillRect(s < 0 ? 0 : X(50), 0, 10 * px, H);
      g.save();
      g.translate(X(s * 55), H / 2);
      g.rotate(s * (Math.PI / 2));
      g.fillStyle = ink;
      g.font = `900 ${Math.round(px * 6.2)}px system-ui, -apple-system, 'Segoe UI', Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const name = teams.home.toUpperCase();
      const room = (logo ? 30 : 44) * px,
        width = g.measureText(name).width;
      if (width > room) g.scale(room / width, 1);
      g.fillText(name, 0, 0);
      g.restore();
    }
    g.strokeStyle = '#f4f4f0';
    g.fillStyle = '#f4f4f0';
    const line = Math.max(2, px * 0.12);
    g.lineWidth = line * 1.6;
    g.strokeRect(line, line, W - line * 2, H - line * 2);
    for (let yd = -50; yd <= 50; yd += 5) g.fillRect(X(yd) - line / 2, 0, line, H);
    for (let yd = -49; yd <= 49; yd++) {
      if (yd % 5 === 0) continue;
      for (const z of [-HALF_W + 0.3, -FIELD.hash, FIELD.hash, HALF_W - 1])
        g.fillRect(X(yd) - line / 2, Z(z), line, px * 0.7);
    }
    // Yard numbers face their own sideline: upright on the near (camera) side.
    g.font = `700 ${Math.round(px * 2.1)}px 'Arial Narrow', 'Roboto Condensed', Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let yd = 10; yd <= 90; yd += 10) {
      const label = String(yd <= 50 ? yd : 100 - yd),
        x = X(yd - 50);
      for (const near of [true, false]) {
        g.save();
        g.translate(x, Z(near ? HALF_W - 9 : -(HALF_W - 9)));
        if (!near) g.rotate(Math.PI);
        g.fillText(label[0] + ' ' + (label[1] || ''), 0, 0);
        g.restore();
      }
    }
    if (logo) {
      const s = 9 * px;
      g.globalAlpha = 0.92;
      g.drawImage(logo, X(0) - s / 2, H / 2 - s / 2, s, s);
      // The home badge also sits at both ends of each end zone, upright to its own end line.
      const e = 5.5 * px;
      for (const end of [-1, 1])
        for (const side of [-1, 1]) {
          g.save();
          g.translate(X(end * 55), Z(side * (HALF_W - 7.5)));
          g.rotate(end * (Math.PI / 2));
          g.drawImage(logo, -e / 2, -e / 2, e, e);
          g.restore();
        }
      g.globalAlpha = 1;
    }
  };
  paint();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (teams.homeLogo) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      paint(img);
      texture.needsUpdate = true;
      onUpdate();
    };
    img.src = teams.homeLogo;
  }
  return texture;
}
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Part = {
  mesh: THREE.InstancedMesh;
  /** Offset of the part's pivot from the player's feet, in the player's own frame. */
  pivot: THREE.Vector3;
  perPlayer: number;
};

export class BroadcastScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.5, 900);
  tier: Tier;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private key: THREE.DirectionalLight;
  private parts: Part[] = [];
  private blobs: THREE.InstancedMesh;
  private ball: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private los: THREE.Mesh;
  private lineToGain: THREE.Mesh;
  private markers: THREE.Group;
  private crowd: { mesh: THREE.InstancedMesh; full: number; hype: { value: number } }[] = [];
  private time = { value: 0 };
  private board: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null = null;
  private logos = new Map<string, HTMLImageElement>();
  private fieldMat: THREE.MeshStandardMaterial;
  private teams: SceneTeams;
  private camPos = new THREE.Vector3(0, 30, 70);
  private camLook = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private fov = 26;
  private stride: Float32Array[] = [];
  private speed: Float32Array[] = [];
  private glows: THREE.Sprite[] = [];
  private confetti!: THREE.InstancedMesh;
  private party = { start: { value: -99 }, origin: { value: new THREE.Vector3() } };
  private lastFocus = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private track: Track | null = null;
  private shot: Shot | null = null;
  private tmp = new THREE.Object3D();
  private m4 = new THREE.Matrix4();
  private root = new THREE.Matrix4();
  private disposed = false;
  private width = 1;
  private height = 1;
  constructor(canvas: HTMLCanvasElement, teams: SceneTeams, tier: Tier) {
    this.teams = teams;
    this.tier = tier;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: tier !== 'low',
      powerPreference: 'high-performance',
      alpha: false,
    });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color('#060912');
    this.scene.fog = new THREE.Fog('#0b1222', 160, 420);
    this.buildSky();
    // Stadium lighting: a high key light for shadows, a cool fill from the sky and a warm bounce.
    const hemi = new THREE.HemisphereLight('#b9c8ff', '#2a3a20', 0.9);
    this.scene.add(hemi);
    this.key = new THREE.DirectionalLight('#fff6e6', 2.2);
    this.key.position.set(-30, 90, 45);
    this.key.castShadow = true;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 2.5;
    const sc = this.key.shadow.camera;
    sc.left = -38;
    sc.right = 38;
    sc.top = 30;
    sc.bottom = -30;
    sc.near = 20;
    sc.far = 220;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight('#cfe0ff', 0.9);
    rim.position.set(40, 70, -60);
    this.scene.add(rim);
    this.fieldMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    this.buildField();
    this.buildStadium();
    this.buildPlayers();
    const blobGeo = new THREE.CircleGeometry(0.55, 16).rotateX(-Math.PI / 2);
    const blobMat = new THREE.MeshBasicMaterial({
      map: blobTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    this.blobs = new THREE.InstancedMesh(blobGeo, blobMat, 22);
    this.blobs.renderOrder = 1;
    this.scene.add(this.blobs);
    const ballGeo = new THREE.SphereGeometry(0.19, 18, 12).scale(1, 0.62, 0.62);
    this.ball = new THREE.Mesh(
      ballGeo,
      new THREE.MeshStandardMaterial({ color: '#7a3b17', roughness: 0.55 }),
    );
    this.ball.castShadow = true;
    const laces = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.02, 0.025),
      new THREE.MeshStandardMaterial({ color: '#f0f0f0' }),
    );
    laces.position.y = 0.118;
    this.ball.add(laces);
    this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.3, 12).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: blobTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      }),
    );
    this.scene.add(this.ballShadow);
    const lineGeo = new THREE.PlaneGeometry(0.28, FIELD.width).rotateX(-Math.PI / 2);
    const lineMat = (c: string) =>
      new THREE.MeshBasicMaterial({
        color: c,
        transparent: true,
        opacity: 0.85,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        depthWrite: false,
      });
    this.los = new THREE.Mesh(lineGeo, lineMat('#2f7dff'));
    this.lineToGain = new THREE.Mesh(lineGeo, lineMat('#ffd31a'));
    this.los.position.y = this.lineToGain.position.y = 0.03;
    this.los.renderOrder = this.lineToGain.renderOrder = 1;
    this.scene.add(this.los, this.lineToGain);
    this.markers = new THREE.Group();
    for (const c of ['#ff7a00', '#ff7a00']) {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6),
        new THREE.MeshStandardMaterial({ color: '#222' }),
      );
      pole.position.y = 1.1;
      const flag = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.35, 0.06),
        new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 }),
      );
      flag.position.y = 2.15;
      const g = new THREE.Group();
      g.add(pole, flag);
      g.position.z = HALF_W + 1.6;
      this.markers.add(g);
    }
    this.scene.add(this.markers);
    this.applyTier(tier);
  }

  private buildSky() {
    const geo = new THREE.SphereGeometry(600, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {},
      vertexShader:
        'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 top = vec3(0.012,0.02,0.05); vec3 mid = vec3(0.05,0.07,0.15); vec3 glow = vec3(0.32,0.27,0.24); vec3 c = mix(mid, top, smoothstep(0.05, 0.6, h)); c += glow * pow(max(0.0, 1.0 - abs(h) * 5.0), 3.0) * 0.6; gl_FragColor = vec4(c, 1.0); }',
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -1;
    this.scene.add(sky);
    const stars = new THREE.BufferGeometry(),
      pts: number[] = [],
      rnd = mulberry(3);
    for (let i = 0; i < 700; i++) {
      const a = rnd() * Math.PI * 2,
        y = 0.25 + rnd() * 0.75,
        r = Math.sqrt(1 - y * y);
      pts.push(Math.cos(a) * r * 580, y * 580, Math.sin(a) * r * 580);
    }
    stars.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.scene.add(
      new THREE.Points(
        stars,
        new THREE.PointsMaterial({
          color: '#cfd8ff',
          size: 1.4,
          sizeAttenuation: false,
          fog: false,
        }),
      ),
    );
  }

  private buildField() {
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(150, FIELD.width + 26).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#24552a', roughness: 0.95 }),
    );
    apron.position.y = -0.02;
    apron.receiveShadow = true;
    this.scene.add(apron);
    // Team areas along each sideline.
    for (const [z, team] of [
      [-(HALF_W + 7), this.teams.home],
      [HALF_W + 7, this.teams.away],
    ] as const) {
      const p = this.teams.colors[team] || { primary: '#333', secondary: '#999' };
      const area = new THREE.Mesh(
        new THREE.PlaneGeometry(50, 5).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: luminance(p.primary) > 0.7 ? p.secondary : p.primary,
          roughness: 0.9,
        }),
      );
      area.position.set(0, -0.01, z);
      area.receiveShadow = true;
      this.scene.add(area);
    }
    const field = new THREE.Mesh(
      new THREE.PlaneGeometry(120, FIELD.width).rotateX(-Math.PI / 2),
      this.fieldMat,
    );
    field.receiveShadow = true;
    this.scene.add(field);
    // Goal posts and pylons.
    const yellow = new THREE.MeshStandardMaterial({
      color: '#f5d10a',
      roughness: 0.4,
      metalness: 0.2,
    });
    for (const s of [-1, 1]) {
      const g = new THREE.Group(),
        post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 3.33, 10), yellow),
        neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.2, 8), yellow),
        bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 6.17, 8), yellow);
      post.position.set(s * 2.2, 1.66, 0);
      neck.rotation.z = Math.PI / 2;
      neck.position.set(s * 1.1, 3.33, 0);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(0, 3.33, 0);
      g.add(post, neck, bar);
      for (const z of [-3.085, 3.085]) {
        const up = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 10, 8), yellow);
        up.position.set(0, 3.33 + 5, z);
        up.castShadow = true;
        g.add(up);
      }
      g.position.x = s * 60;
      g.traverse((o) => (o.castShadow = true));
      this.scene.add(g);
      for (const x of [50, 60])
        for (const z of [-HALF_W, HALF_W]) {
          const pylon = new THREE.Mesh(
            new THREE.BoxGeometry(0.13, 0.5, 0.13),
            new THREE.MeshStandardMaterial({
              color: '#ff6a00',
              emissive: '#ff4a00',
              emissiveIntensity: 0.25,
            }),
          );
          pylon.position.set(s * x, 0.25, z);
          this.scene.add(pylon);
        }
    }
  }

  private buildStadium() {
    const concrete = new THREE.MeshStandardMaterial({ color: '#3b4049', roughness: 0.9 }),
      dark = new THREE.MeshStandardMaterial({ color: '#1d2129', roughness: 0.85 }),
      rnd = mulberry(11);
    const home = this.teams.colors[this.teams.home] || { primary: '#777', secondary: '#ccc' },
      away = this.teams.colors[this.teams.away] || { primary: '#777', secondary: '#ccc' };
    // Seating bowl: stepped stands on all four sides, and the home school's upper decks above
    // them (north is +z, east is +x). A zone closed for a build stands empty.
    const shape = this.teams.stadium ?? STANDARD,
      lowRows = Math.max(16, Math.min(30, shape.rows));
    type Stand = {
      len: number;
      rows: number;
      start: number;
      lift: number;
      axis: 'x' | 'z';
      sign: number;
      away: boolean;
      empty?: boolean;
    };
    const stands: Stand[] = [];
    for (const [zone, axis, sign] of [
      ['north', 'x', 1],
      ['south', 'x', -1],
      ['east', 'z', 1],
      ['west', 'z', -1],
    ] as const) {
      const side = axis === 'x',
        deck = shape.decks[zone],
        empty = shape.closed === zone;
      stands.push({
        len: side ? 128 : 74,
        rows: side ? lowRows : Math.round(lowRows * 0.85),
        start: side ? HALF_W + 12 : 70,
        lift: 1.5,
        axis,
        sign,
        away: zone === 'east',
        empty,
      });
      if (deck > 0)
        stands.push({
          len: side ? 120 : 70,
          rows: deck > 1 ? 22 : 16,
          start: side ? HALF_W + 42 : 98,
          lift: side ? 22 : 19,
          axis,
          sign,
          away: zone === 'east',
        });
    }
    const seats: THREE.Matrix4[][] = [[], []],
      colors: THREE.Color[][] = [[], []];
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      v = new THREE.Vector3(),
      sc = new THREE.Vector3(1, 1, 1);
    const pal = (p: Palette, k: number) =>
      k < 0.55
        ? color(p.primary)
        : k < 0.8
          ? color(p.secondary)
          : color(k < 0.9 ? '#e9e9e9' : '#2a2a2a');
    for (const st of stands) {
      const depth = st.rows * 1.05 + 2,
        rise = st.rows * 0.62;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), concrete);
      const along = st.len,
        out = st.start + depth / 2;
      if (st.axis === 'x') {
        slab.scale.set(along, 1, depth / Math.cos(Math.atan(rise / depth)));
        slab.position.set(0, st.lift + rise / 2 - 0.6, st.sign * out);
        slab.rotation.x = st.sign * -Math.atan(rise / depth);
      } else {
        slab.scale.set(depth / Math.cos(Math.atan(rise / depth)), 1, along);
        slab.position.set(st.sign * out, st.lift + rise / 2 - 0.6, 0);
        slab.rotation.z = st.sign * Math.atan(rise / depth);
      }
      slab.receiveShadow = true;
      this.scene.add(slab);
      // Back wall and fascia.
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), dark);
      if (st.axis === 'x') {
        wall.scale.set(along, st.lift + rise + 4, 1.5);
        wall.position.set(0, (st.lift + rise + 4) / 2 - 0.5, st.sign * (st.start + depth + 0.8));
      } else {
        wall.scale.set(1.5, st.lift + rise + 4, along);
        wall.position.set(st.sign * (st.start + depth + 0.8), (st.lift + rise + 4) / 2 - 0.5, 0);
      }
      this.scene.add(wall);
      if (st.lift > 5) {
        const fascia = new THREE.Mesh(
          new THREE.BoxGeometry(st.axis === 'x' ? along : 1.2, 2.2, st.axis === 'x' ? 1.2 : along),
          new THREE.MeshStandardMaterial({
            color: luminance(home.primary) > 0.7 ? home.secondary : home.primary,
            roughness: 0.6,
            emissive: luminance(home.primary) > 0.7 ? home.secondary : home.primary,
            emissiveIntensity: 0.15,
          }),
        );
        if (st.axis === 'x') fascia.position.set(0, st.lift - 0.6, st.sign * (st.start - 0.4));
        else fascia.position.set(st.sign * (st.start - 0.4), st.lift - 0.6, 0);
        this.scene.add(fascia);
      }
      const across = Math.floor(along / 0.62);
      for (let row = 0; row < (st.empty ? 0 : st.rows); row++) {
        const o = st.start + 1 + row * 1.05,
          h = st.lift + row * 0.62 + 0.15;
        for (let i = 0; i < across; i++) {
          if (rnd() < 0.06) continue;
          const a = -along / 2 + (i + 0.5) * 0.62 + (rnd() - 0.5) * 0.12;
          const awayFan = st.away ? rnd() < 0.7 : rnd() < 0.08;
          if (st.axis === 'x') v.set(a, h, st.sign * o);
          else v.set(st.sign * o, h, a);
          q.setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            st.axis === 'x'
              ? st.sign > 0
                ? Math.PI
                : 0
              : st.sign > 0
                ? -Math.PI / 2
                : Math.PI / 2,
          );
          sc.set(0.9 + rnd() * 0.25, 0.85 + rnd() * 0.35, 1);
          m.compose(v, q, sc);
          const k = awayFan ? 1 : 0;
          seats[k].push(m.clone());
          colors[k].push(pal(awayFan ? away : home, rnd()).multiplyScalar(0.75 + rnd() * 0.35));
        }
      }
    }
    // Lower tiers draw a prefix of each crowd, so shuffle seats to thin them evenly.
    for (let k = 0; k < 2; k++)
      for (let i = seats[k].length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [seats[k][i], seats[k][j]] = [seats[k][j], seats[k][i]];
        [colors[k][i], colors[k][j]] = [colors[k][j], colors[k][i]];
      }
    // Crowd: one instanced mesh per fan base, so each side can stand and cheer on its own.
    const body = new THREE.BoxGeometry(0.42, 0.62, 0.34).translate(0, 0.31, 0);
    for (let k = 0; k < 2; k++) {
      const hype = { value: 0 };
      const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = this.time;
        shader.uniforms.uHype = hype;
        shader.vertexShader =
          'uniform float uTime; uniform float uHype;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            float seed = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
            float bob = sin(uTime * (3.0 + seed * 3.0) + seed * 40.0);
            transformed.y += (0.025 + uHype * 0.22) * max(0.0, bob) + uHype * 0.12 * step(0.5, seed);`,
          );
      };
      const mesh = new THREE.InstancedMesh(body, mat, Math.max(1, seats[k].length));
      seats[k].forEach((mm, i) => {
        mesh.setMatrixAt(i, mm);
        mesh.setColorAt(i, colors[k][i]);
      });
      mesh.count = seats[k].length;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.crowd.push({ mesh, full: seats[k].length, hype });
    }
    // School flags wave along the top of each end zone's stands.
    const flagGeo = new THREE.PlaneGeometry(4.4, 2.8, 10, 1).translate(2.2, 0, 0),
      flagMat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide });
    flagMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float seed = float(gl_InstanceID) * 1.7;
          float reach = position.x / 4.4;
          transformed.z += sin(uTime * 4.2 + position.x * 1.5 + seed) * 0.45 * reach;
          transformed.y += sin(uTime * 3.1 + position.x * 1.1 + seed) * 0.12 * reach;`,
        );
    };
    const flags = new THREE.InstancedMesh(flagGeo, flagMat, 12),
      poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 6), dark, 12);
    for (let i = 0; i < 12; i++) {
      const end = i < 6 ? -1 : 1,
        zz = -25 + (i % 6) * 10,
        x = end * 96;
      m.compose(new THREE.Vector3(x, 18, zz), q.identity(), sc.set(1, 1, 1));
      poles.setMatrixAt(i, m);
      m.compose(
        new THREE.Vector3(x, 20, zz),
        q.setFromEuler(new THREE.Euler(0, end < 0 ? Math.PI / 2 : -Math.PI / 2, 0)),
        sc,
      );
      flags.setMatrixAt(i, m);
      const p = end > 0 ? away : home;
      flags.setColorAt(i, color(i % 2 ? p.secondary : p.primary));
    }
    q.identity();
    this.scene.add(flags, poles);
    // Confetti for touchdowns: every piece flies in the vertex shader, so a burst costs no CPU.
    const bit = new THREE.PlaneGeometry(0.34, 0.22),
      bitMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
    bitMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.uniforms.uStart = this.party.start;
      shader.uniforms.uOrigin = this.party.origin;
      shader.vertexShader =
        'uniform float uTime; uniform float uStart; uniform vec3 uOrigin;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `float id = float(gl_InstanceID);
          float r1 = fract(sin(id * 12.9898) * 43758.5453);
          float r2 = fract(sin(id * 78.233) * 12345.678);
          float r3 = fract(sin(id * 39.425) * 24634.634);
          float age = uTime - uStart - r3 * 0.6;
          float on = step(0.0, age) * step(age, 5.5);
          float spin = age * (4.0 + r1 * 6.0) + id;
          vec3 transformed = position * on;
          transformed.xz = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * transformed.xz;
          transformed.yz = mat2(cos(spin * 0.7), -sin(spin * 0.7), sin(spin * 0.7), cos(spin * 0.7)) * transformed.yz;
          vec3 start = uOrigin + vec3((r1 - 0.5) * 22.0, 22.0 + r2 * 10.0, (r2 - 0.5) * 50.0);
          transformed += start + vec3(sin(age * 2.0 + id) * 1.2, -age * (2.6 + r3 * 1.6), cos(age * 1.7 + id) * 1.2);
          transformed.y = max(transformed.y, 0.05);`,
        );
    };
    this.confetti = new THREE.InstancedMesh(bit, bitMat, CONFETTI);
    this.confetti.frustumCulled = false;
    this.scene.add(this.confetti);
    // Light towers with glowing banks, and a press box on the far side.
    const glow = new THREE.MeshStandardMaterial({
      color: '#fffaf0',
      emissive: '#fff4dc',
      emissiveIntensity: 9,
    });
    for (const x of [-70, 0, 70])
      for (const z of [-1, 1]) {
        if (x === 0 && z > 0) continue;
        const height = 62,
          pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, height, 8), dark);
        const px = x * (x === 0 ? 1 : 1.02),
          pz = z * (HALF_W + 62);
        pole.position.set(px, height / 2, pz);
        this.scene.add(pole);
        const bank = new THREE.Mesh(new THREE.BoxGeometry(14, 5, 0.8), glow);
        bank.position.set(px, height + 1, pz - z * 0.6);
        bank.lookAt(0, 0, 0);
        this.scene.add(bank);
        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTexture(),
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
            opacity: 0.85,
            fog: false,
          }),
        );
        halo.position.copy(bank.position);
        halo.scale.set(34, 22, 1);
        this.glows.push(halo);
        this.scene.add(halo);
      }
    const press = new THREE.Mesh(new THREE.BoxGeometry(70, 7, 6), dark);
    press.position.set(0, 46, -(HALF_W + 74));
    this.scene.add(press);
    const windows = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 3.2),
      new THREE.MeshStandardMaterial({
        color: '#ffe9b8',
        emissive: '#ffd890',
        emissiveIntensity: 1.4,
      }),
    );
    windows.position.set(0, 46.5, -(HALF_W + 70.9));
    this.scene.add(windows);
    // Video board behind the visitors' end zone shows the live score.
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 384;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 15),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    screen.position.set(102, 36, 0);
    screen.rotation.y = -Math.PI / 2;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2, 18, 43), dark);
    frame.position.set(103.2, 36, 0);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(2, 30, 3), dark);
    stand.position.set(103.2, 14, 0);
    this.scene.add(frame, stand, screen);
    this.board = { canvas, texture };
    this.updateBoard(0, 0, 1, 900);
    for (const [team, src] of [
      [this.teams.home, this.teams.homeLogo],
      [this.teams.away, this.teams.awayLogo],
    ] as const) {
      if (!src) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.disposed) return;
        this.logos.set(team, img);
        this.updateBoard(...this.lastBoard);
      };
      img.src = src;
    }
  }

  private lastBoard: [number, number, number, number] = [0, 0, 1, 900];
  setAbbr(abbr: Record<string, string>) {
    this.teams = { ...this.teams, abbr };
    this.updateBoard(...this.lastBoard);
  }
  /** Redraws the video board. */
  updateBoard(homeScore: number, awayScore: number, quarter: number, clock: number) {
    if (!this.board) return;
    this.lastBoard = [homeScore, awayScore, quarter, clock];
    const g = this.board.canvas.getContext('2d')!,
      { home, away, colors, abbr } = this.teams;
    g.fillStyle = '#05070c';
    g.fillRect(0, 0, 1024, 384);
    const draw = (team: string, score: number, x: number) => {
      const p = colors[team] || { primary: '#444', secondary: '#ccc' };
      g.fillStyle = luminance(p.primary) > 0.7 ? p.secondary : p.primary;
      g.fillRect(x, 40, 440, 230);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      const logo = this.logos.get(team);
      // School badge on the left of each panel when it has loaded, the abbreviation otherwise.
      if (logo) g.drawImage(logo, x + 20, 75, 160, 160);
      g.font = '800 60px system-ui, Arial, sans-serif';
      g.fillText(abbr[team] || team.slice(0, 4).toUpperCase(), logo ? x + 310 : x + 220, 110);
      g.font = '900 130px system-ui, Arial, sans-serif';
      g.fillText(String(score), logo ? x + 310 : x + 220, 250);
    };
    draw(away, awayScore, 48);
    draw(home, homeScore, 536);
    g.fillStyle = '#ffd31a';
    g.font = '700 54px system-ui, Arial, sans-serif';
    g.textAlign = 'center';
    const q = quarter > 4 ? 'OT' + (quarter > 5 ? quarter - 4 : '') : 'Q' + quarter;
    g.fillText(
      q + '  ' + Math.floor(clock / 60) + ':' + String(clock % 60).padStart(2, '0'),
      512,
      340,
    );
    this.board.texture.needsUpdate = true;
  }

  private buildPlayers() {
    const rounded = (w: number, h: number, d: number, r: number) =>
      new RoundedBoxGeometry(w, h, d, 2, r);
    const limb = (radius: number, length: number, y: number, sides: number) =>
      new THREE.CapsuleGeometry(radius, length, 3, sides).translate(0, y, 0);
    const pads = new THREE.SphereGeometry(0.5, 12, 6).scale(0.74, 0.22, 0.44);
    const helmet = new THREE.SphereGeometry(0.175, 14, 10).scale(1, 0.97, 1.12);
    // Facemask: two bars bent around the front of the helmet.
    const bar = (y: number) =>
      new THREE.TorusGeometry(0.19, 0.014, 4, 12, Math.PI).rotateX(Math.PI / 2).translate(0, y, 0);
    const mask = mergeGeometries([bar(-0.02), bar(-0.09)])!;
    const shoe = new THREE.CapsuleGeometry(0.07, 0.16, 2, 6).rotateX(Math.PI / 2);
    const mat = () => new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
    const defs: [THREE.BufferGeometry, THREE.Vector3, number, THREE.Material?][] = [
      // legs hang from the hips; arms from the shoulders
      [limb(0.095, 0.73, -0.46, 8), new THREE.Vector3(0.12, 0.94, 0), 2],
      [rounded(0.44, 0.3, 0.3, 0.09), new THREE.Vector3(0, 1.02, 0), 1],
      [rounded(0.5, 0.48, 0.32, 0.1), new THREE.Vector3(0, 1.38, 0), 1],
      [pads, new THREE.Vector3(0, 1.6, 0), 1],
      [limb(0.068, 0.49, -0.3, 6), new THREE.Vector3(0.38, 1.58, 0), 2],
      [
        helmet,
        new THREE.Vector3(0, 1.86, 0),
        1,
        new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.35 }),
      ],
      [
        mask,
        new THREE.Vector3(0, 1.86, 0),
        1,
        new THREE.MeshStandardMaterial({ color: '#d8d8d8', roughness: 0.4, metalness: 0.4 }),
      ],
      [
        shoe,
        new THREE.Vector3(0.12, 0.07, 0.05),
        2,
        new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.6 }),
      ],
    ];
    for (const [geo, pivot, per, material] of defs) {
      const mesh = new THREE.InstancedMesh(geo, material || mat(), 22 * per);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(mesh);
      this.parts.push({ mesh, pivot, perPlayer: per });
    }
    // Jersey numbers on the chest and back: one atlas of 00-99, each plate picks its cell.
    const plate = new THREE.PlaneGeometry(0.3, 0.24);
    plate.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(44 * 2), 2));
    const numMat = new THREE.MeshStandardMaterial({
      map: numberAtlas(),
      transparent: true,
      alphaTest: 0.4,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    numMat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute vec2 aCell;\n' +
        shader.vertexShader.replace(
          '#include <uv_vertex>',
          '#include <uv_vertex>\nvMapUv = (vMapUv + aCell) * 0.1;',
        );
    };
    const numbers = new THREE.InstancedMesh(plate, numMat, 44);
    numbers.frustumCulled = false;
    numbers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(numbers);
    this.parts.push({ mesh: numbers, pivot: new THREE.Vector3(0, 1.4, 0.172), perPlayer: 2 });
  }

  private paintUniforms(track: Track) {
    const [legs, hips, torso, pads, arms, helmet, , , numbers] = this.parts;
    const slot = new Map<string, number>(),
      cells = numbers.mesh.geometry.getAttribute('aCell') as THREE.InstancedBufferAttribute;
    track.actors.forEach((a, i) => {
      const p = this.teams.colors[a.team] || { primary: '#555', secondary: '#ddd' },
        u = uniform(p, a.team === this.teams.home);
      const set = (part: Part, c: string, k = 0) =>
        part.mesh.setColorAt(i * part.perPlayer + k, color(c));
      set(legs, u.pants, 0);
      set(legs, u.pants, 1);
      set(hips, u.pants);
      set(torso, u.jersey);
      set(pads, u.jersey);
      set(arms, u.jersey, 0);
      set(arms, u.jersey, 1);
      set(helmet, u.helmet);
      set(numbers, u.number, 0);
      set(numbers, u.number, 1);
      const n = jersey(a.team, a.role, slot.get(a.team + a.role) || 0);
      slot.set(a.team + a.role, (slot.get(a.team + a.role) || 0) + 1);
      for (const k of [0, 1]) cells.setXY(i * 2 + k, n % 10, 9 - Math.floor(n / 10));
    });
    cells.needsUpdate = true;
    for (const part of this.parts)
      if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
  }

  applyTier(tier: Tier) {
    this.tier = tier;
    const s = TIERS[tier];
    this.renderer.shadowMap.enabled = s.shadows;
    this.key.castShadow = s.shadows;
    if (this.key.shadow.mapSize.x !== s.shadowSize) {
      this.key.shadow.mapSize.set(s.shadowSize, s.shadowSize);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    // Soft contact shadows stay under every player; with real shadows they only darken the feet.
    (this.blobs.material as THREE.MeshBasicMaterial).opacity = s.shadows ? 0.32 : 0.55;
    this.ballShadow.visible = !s.shadows;
    // Without bloom, light banks get a cheap painted glow instead.
    for (const g of this.glows) g.visible = !s.bloom;
    this.confetti.count = tier === 'low' ? 160 : CONFETTI;
    for (const c of this.crowd) c.mesh.count = Math.floor(c.full * s.crowd);
    const old = this.fieldMat.map;
    if (!old || (old.image as HTMLCanvasElement).width !== s.field) {
      this.fieldMat.map = fieldTexture(
        s.field,
        this.teams,
        () => (this.fieldMat.needsUpdate = true),
      );
      this.fieldMat.map.anisotropy = Math.min(
        tier === 'low' ? 4 : 16,
        this.renderer.capabilities.getMaxAnisotropy(),
      );
      this.fieldMat.needsUpdate = true;
      old?.dispose();
    }
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (s.bloom) {
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 2.6);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize(this.width, this.height);
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    const s = TIERS[this.tier];
    this.renderer.setPixelRatio(
      Math.max(
        0.75,
        Math.min(
          window.devicePixelRatio || 1,
          s.pixelRatio,
          Math.sqrt(s.maxPixels / (this.width * this.height)),
        ),
      ),
    );
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(this.width, this.height);
    }
  }

  /** An empty, lit stadium for menus: no players, ball or yard lines. */
  emptyStadium() {
    for (const p of this.parts) p.mesh.visible = false;
    this.blobs.visible = false;
    this.ball.visible = false;
    this.ballShadow.visible = false;
    this.los.visible = false;
    this.lineToGain.visible = false;
    this.markers.visible = false;
  }

  setShot(shot: Shot, track: Track) {
    this.shot = shot;
    this.track = track;
    this.paintUniforms(track);
    // Smoothed speed, and a stride phase whose steps cover the ground they travel, so feet
    // plant instead of sliding: slow players take short quick steps, sprinters long ones.
    this.speed = [];
    this.stride = track.actors.map((a) => {
      const n = track.frames,
        raw = new Float32Array(n),
        sp = new Float32Array(n),
        ph = new Float32Array(n);
      for (let f = 1; f < n; f++)
        raw[f] = Math.hypot(a.x[f] - a.x[f - 1], a.z[f] - a.z[f - 1]) * FPS;
      raw[0] = raw[Math.min(1, n - 1)];
      for (let f = 0; f < n; f++) {
        let sum = 0,
          c = 0;
        for (let j = Math.max(0, f - 2); j <= Math.min(n - 1, f + 2); j++, c++) sum += raw[j];
        sp[f] = sum / c;
      }
      for (let f = 1; f < n; f++) {
        const run = Math.max(0.25, Math.min(1, sp[f] / 6.5)),
          reach = 2 * 0.95 * Math.sin(0.85 * run);
        ph[f] = ph[f - 1] + ((raw[f] / FPS) * Math.PI) / reach;
      }
      this.speed.push(sp);
      return ph;
    });
    const losX = shot.dir * (shot.los - 50),
      showLines = shot.kind === 'scrimmage' || shot.kind === 'penalty';
    this.los.visible =
      showLines ||
      shot.kind === 'two-point' ||
      shot.kind === 'field-goal' ||
      shot.kind === 'extra-point' ||
      shot.kind === 'punt';
    this.los.position.x = losX;
    this.lineToGain.visible = showLines && shot.lineToGain !== null;
    if (shot.lineToGain !== null) this.lineToGain.position.x = shot.dir * (shot.lineToGain - 50);
    this.markers.visible = showLines;
    this.markers.children[0].position.x = losX;
    this.markers.children[1].position.x =
      shot.lineToGain !== null ? shot.dir * (shot.lineToGain - 50) : losX;
    this.markers.children[1].visible = shot.lineToGain !== null;
  }

  /** Confetti over the end zone the ball is in, in the scoring team's colors. */
  celebrate(team: string) {
    const p = this.teams.colors[team] || { primary: '#ffffff', secondary: '#cccccc' },
      choices = [p.primary, p.secondary, '#ffffff'].map(color);
    for (let i = 0; i < CONFETTI; i++) this.confetti.setColorAt(i, choices[i % 3]);
    if (this.confetti.instanceColor) this.confetti.instanceColor.needsUpdate = true;
    this.party.origin.value.set(Math.sign(this.focus.x || 1) * 52, 0, 0);
    this.party.start.value = this.time.value;
  }

  setHype(home: number, away: number) {
    this.crowd[0].hype.value = home;
    this.crowd[1].hype.value = away;
  }

  /** Poses every player for time t (seconds into the track). */
  private pose(t: number) {
    const track = this.track!,
      fr = Math.min(track.frames - 1, Math.max(0, t * FPS)),
      f0 = Math.floor(fr),
      f1 = Math.min(track.frames - 1, f0 + 1),
      k = fr - f0;
    const [legs, hips, torso, pads, arms, helmet, mask, shoes, numbers] = this.parts;
    const T = this.tmp,
      rootQ = new THREE.Quaternion(),
      partQ = new THREE.Quaternion(),
      e = new THREE.Euler(),
      pos = new THREE.Vector3(),
      scl = new THREE.Vector3(PLAYER_SCALE, PLAYER_SCALE, PLAYER_SCALE);
    const ballX = track.ball.x[f0] + (track.ball.x[f1] - track.ball.x[f0]) * k,
      ballZ = track.ball.z[f0] + (track.ball.z[f1] - track.ball.z[f0]) * k;
    const wrap = (r: number) =>
      r > Math.PI ? r - Math.PI * 2 : r < -Math.PI ? r + Math.PI * 2 : r;
    track.actors.forEach((a, i) => {
      const x = a.x[f0] + (a.x[f1] - a.x[f0]) * k,
        z = a.z[f0] + (a.z[f1] - a.z[f0]) * k;
      const yaw = a.yaw[f0] + wrap(a.yaw[f1] - a.yaw[f0]) * k,
        pose = a.pose[f0] as Pose,
        sp = this.speed[i],
        speed = sp[f0] + (sp[f1] - sp[f0]) * k,
        ph = this.stride[i],
        phase = ph[f0] + (ph[f1] - ph[f0]) * k,
        run = Math.min(1, speed / 6.5);
      // How long this pose has held: falls and celebrations play out, and every change of pose
      // blends from the last one over a fifth of a second instead of snapping.
      let since = 0;
      for (let f = f0; f > 0 && a.pose[f - 1] === pose && since < 20; f--) since++;
      let st = stance(pose, since + k, run, phase);
      const from = f0 - since - 1;
      if (since < 7 && from >= 0) {
        const w = Math.min(1, (since + k) / 7);
        st = mixStance(stance(a.pose[from] as Pose, 20, run, phase), st, w * w * (3 - 2 * w));
      }
      let armRaise = st.armRaise;
      if (i === track.star && track.throwAt !== null && pose === 1) {
        const w = t - track.throwAt;
        if (w > -0.35 && w < 0.25) armRaise = Math.max(armRaise, 2.6 - Math.max(0, w) * 6);
      }
      // Lean into cuts, and look toward the ball.
      const ya = Math.max(0, f0 - 2),
        yb = Math.min(track.frames - 1, f0 + 2),
        turn = (wrap(a.yaw[yb] - a.yaw[ya]) * FPS) / Math.max(1, yb - ya),
        roll = Math.max(-0.32, Math.min(0.32, -turn * 0.07 * run));
      let head = 0;
      if (track.holder[f0] !== i && (pose === 0 || pose === 1)) {
        const off = wrap(Math.atan2(ballX - x, ballZ - z) - yaw);
        if (Math.hypot(ballX - x, ballZ - z) > 1.5 && Math.abs(off) < 2.2)
          head = Math.max(-0.7, Math.min(0.7, off));
      }
      e.set(st.pitch, yaw, roll, 'YXZ');
      rootQ.setFromEuler(e);
      pos.set(x, st.lift - st.crouch, z);
      this.root.compose(pos, rootQ, scl);
      const place = (part: Part, j: number, local: THREE.Vector3, rx: number, rz = 0, ry = 0) => {
        T.position.copy(local);
        T.rotation.set(rx, ry, rz);
        T.scale.set(1, 1, 1);
        T.updateMatrix();
        this.m4.multiplyMatrices(this.root, T.matrix);
        part.mesh.setMatrixAt(i * part.perPlayer + j, this.m4);
      };
      const lp = legs.pivot,
        ap = arms.pivot,
        legY = lp.y + st.crouch * 0.5;
      place(legs, 0, new THREE.Vector3(-lp.x, legY, 0), st.legSwing - st.squat);
      place(legs, 1, new THREE.Vector3(lp.x, legY, 0), -st.legSwing - st.squat - st.kneel);
      // Feet sit under the swinging legs.
      const footY = shoes.pivot.y + st.crouch * 0.2;
      place(shoes, 0, new THREE.Vector3(-lp.x, footY, Math.sin(st.legSwing) * 0.45), 0);
      place(shoes, 1, new THREE.Vector3(lp.x, footY, -Math.sin(st.legSwing) * 0.45), 0);
      place(hips, 0, hips.pivot, 0);
      place(torso, 0, torso.pivot, 0);
      place(pads, 0, pads.pivot, 0);
      const np = numbers.pivot;
      place(numbers, 0, np, 0);
      place(numbers, 1, new THREE.Vector3(np.x, np.y, -np.z), 0, 0, Math.PI);
      const carrying = track.holder[f0] === i;
      place(
        arms,
        0,
        new THREE.Vector3(-ap.x, ap.y, 0),
        carrying ? -1.1 : st.armSwing - armRaise,
        armRaise ? 0.2 : 0.12,
      );
      place(
        arms,
        1,
        new THREE.Vector3(ap.x, ap.y, 0),
        -st.armSwing - armRaise,
        armRaise ? -0.2 : -0.12,
      );
      place(helmet, 0, helmet.pivot, 0, 0, head);
      place(mask, 0, mask.pivot, 0, 0, head);
      partQ.identity();
      this.m4.compose(
        new THREE.Vector3(x, 0.025, z),
        partQ,
        new THREE.Vector3(pose === 2 ? 1.6 : 1, 1, pose === 2 ? 1.6 : 1),
      );
      this.blobs.setMatrixAt(i, this.m4);
    });
    for (const p of this.parts) p.mesh.instanceMatrix.needsUpdate = true;
    this.blobs.instanceMatrix.needsUpdate = true;
    // Ball
    const bx = track.ball.x[f0] + (track.ball.x[f1] - track.ball.x[f0]) * k,
      by = track.ball.y[f0] + (track.ball.y[f1] - track.ball.y[f0]) * k,
      bz = track.ball.z[f0] + (track.ball.z[f1] - track.ball.z[f0]) * k,
      holder = track.holder[f0];
    if (holder >= 0) {
      const a = track.actors[holder],
        yaw = a.yaw[f0];
      this.ball.position.set(bx + Math.sin(yaw) * 0.3, by, bz + Math.cos(yaw) * 0.3);
      this.ball.rotation.set(0, yaw - Math.PI / 2, 0.35);
    } else {
      this.ball.position.set(bx, by, bz);
      const vx = track.ball.x[f1] - track.ball.x[f0],
        vy = track.ball.y[f1] - track.ball.y[f0],
        vz = track.ball.z[f1] - track.ball.z[f0];
      if (Math.hypot(vx, vz) > 0.01) {
        const heading = Math.atan2(vx, vz) - Math.PI / 2,
          climb = Math.atan2(vy, Math.hypot(vx, vz));
        if (track.kicked && by > 0.4) this.ball.rotation.set(0, heading, t * 14);
        else this.ball.rotation.set(t * 22, heading, climb);
      }
    }
    this.ballShadow.position.set(bx, 0.03, bz);
    this.focus.set(bx, by, bz);
  }

  /** Points the camera for a live, presnap or replay view. instant cuts instead of easing. */
  private aim(mode: Mode, dt: number, instant: boolean, t: number, camT = t) {
    const s = this.shot,
      dir = s ? s.dir : 1,
      f = this.focus,
      pos = new THREE.Vector3(),
      look = new THREE.Vector3();
    let fov = 26;
    const inAir =
      !!this.track &&
      this.track.holder[Math.min(this.track.frames - 1, Math.floor(t * FPS))] < 0 &&
      f.y > 2;
    const kick = s && (s.kind === 'kickoff' || s.kind === 'punt' || s.kind === 'onside');
    // The camera operator leads the ball a little, so a runner in the open has room ahead.
    const lead = Math.max(-6, Math.min(6, this.vel.x * 0.35));
    switch (mode) {
      case 'broadcast': {
        const x = f.x + dir * (kick ? 0 : 5) + lead;
        pos.set(x, 28, HALF_W + 28);
        look.set(x, 0, f.z * 0.35 - 2);
        fov = kick || inAir ? 30 : 21;
        // Push in on the big moment once the whistle blows.
        const tr = this.track;
        if (s && tr && (s.touchdown || s.turnover || s.big || s.play === 'sack')) {
          const k = ease((t - tr.dead + 0.25) / 0.9);
          fov *= 1 - 0.2 * k;
        }
        break;
      }
      case 'skycam':
        pos.set(f.x - dir * 15, 9.5, f.z * 0.6);
        look.set(f.x + dir * 10, 0, f.z * 0.85);
        fov = 52;
        break;
      case 'all22':
        pos.set(f.x, 58, HALF_W + 24);
        look.set(f.x, 0, 0);
        fov = 36;
        break;
      case 'endzone':
        pos.set(dir * 72, 15, f.z * 0.2);
        look.set(f.x, 1, f.z);
        fov = Math.max(
          10,
          Math.min(
            30,
            2 * Math.atan(16 / Math.max(10, Math.abs(dir * 72 - f.x))) * (180 / Math.PI),
          ),
        );
        break;
      case 'field':
        pos.set(
          f.x - dir * 6,
          2.4,
          Math.max(-HALF_W - 4, Math.min(HALF_W + 4, f.z + (f.z > 0 ? -16 : 16))),
        );
        look.set(f.x + dir * 2, 1.1, f.z);
        fov = 40;
        break;
      case 'beauty': {
        const a = t * 0.08 + 0.6;
        pos.set(Math.cos(a) * 125, 48, Math.sin(a) * 95);
        look.set(0, 0, 0);
        fov = 42;
        break;
      }
      // The open and close. camT is seconds into the beat; each beat cuts in.
      case 'flyover': {
        const k = ease(camT / 6.5);
        pos.set(-170 + 110 * k, 105 - 74 * k, 160 - 88 * k);
        look.set(-10 * (1 - k), 0, 0);
        fov = 44 - 10 * k;
        break;
      }
      case 'pullout': {
        const k = ease(camT / 5);
        pos.set(10 + 60 * k, 16 + 60 * k, 44 + 100 * k);
        look.set(0, 0, 0);
        fov = 36 + 6 * k;
        break;
      }
      case 'crowd-home': {
        const x = -40 + camT * 6;
        pos.set(x, 3.2, HALF_W - 3);
        look.set(x + 8, 11, -(HALF_W + 28));
        fov = 30;
        break;
      }
      case 'crowd-away': {
        const z = -22 + camT * 6;
        pos.set(38, 4.5, z * 0.6);
        look.set(86, 10, z);
        fov = 36;
        break;
      }
      case 'team-home':
      case 'team-away': {
        // Field level, in front of the team's line, so the shot fills with its helmets and colors.
        const team = mode === 'team-home' ? this.teams.home : this.teams.away,
          mine = new THREE.Vector3(),
          other = new THREE.Vector3();
        let n = 0,
          m = 0;
        for (const a of this.track?.actors || [])
          if (a.team === team) {
            mine.x += a.x[0];
            mine.z += a.z[0];
            n++;
          } else {
            other.x += a.x[0];
            m++;
          }
        if (n) mine.multiplyScalar(1 / n);
        if (m) other.multiplyScalar(1 / m);
        const toward = other.x >= mine.x ? 1 : -1;
        pos.set(mine.x + toward * 9, 1.7, mine.z + 7 - camT * 2.2);
        look.set(mine.x, 1.3, mine.z - camT * 0.8);
        fov = 44;
        break;
      }
      case 'midfield': {
        const a = camT * 0.12 + 1.15;
        pos.set(Math.cos(a) * 30, 8 + camT * 0.8, Math.sin(a) * 30);
        look.set(0, 0, 0);
        fov = 40;
        break;
      }
      case 'board':
        pos.set(64 - camT * 2, 21, -26 + camT);
        look.set(102, 35, 0);
        fov = 30;
        break;
    }
    // A slight handheld drift on the live and replay cameras, as on TV.
    if (!SCRIPTED.has(mode)) {
      const c = this.time.value,
        amp = mode === 'all22' ? 0.4 : 1;
      pos.x += (Math.sin(c * 0.71) * 0.22 + Math.sin(c * 1.93) * 0.07) * amp;
      pos.y += (Math.sin(c * 0.53 + 1.3) * 0.14 + Math.sin(c * 2.3) * 0.04) * amp;
      look.x += Math.sin(c * 0.61 + 2.1) * 0.12 * amp;
      look.y += Math.sin(c * 0.83 + 0.4) * 0.08 * amp;
    }
    // Keep the same width of field in view on tall screens such as phones held upright.
    const aspect = this.camera.aspect;
    if (aspect < 1.5 && !SCRIPTED.has(mode))
      fov = Math.min(
        75,
        (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * (1.5 / aspect)) * 180) / Math.PI,
      );
    const k =
      instant || (SCRIPTED.has(mode) && mode !== 'beauty')
        ? 1
        : 1 - Math.exp(-dt * (mode === 'broadcast' ? 3 : 5));
    this.camPos.lerp(pos, k);
    this.camLook.lerp(look, k);
    this.fov += (fov - this.fov) * (k === 1 ? 1 : 1 - Math.exp(-dt * 2.5));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    // The shadow camera follows the action so shadows stay crisp.
    this.key.position.set(f.x - 30, 90, f.z + 45);
    this.key.target.position.set(f.x, 0, f.z);
  }

  /** Renders one frame. t is seconds into the current track. */
  draw(t: number, mode: Mode, dt: number, clock: number, instant = false, camT = t) {
    if (this.disposed) return;
    this.time.value = clock;
    if (this.track) this.pose(t);
    // Ball speed for the camera's lead, eased so cuts don't jerk the frame.
    const moved = this.focus.distanceTo(this.lastFocus);
    if (instant || moved > 2) this.vel.set(0, 0, 0);
    else if (dt > 0)
      this.vel.lerp(
        new THREE.Vector3().subVectors(this.focus, this.lastFocus).multiplyScalar(1 / dt),
        1 - Math.exp(-dt * 3),
      );
    this.lastFocus.copy(this.focus);
    this.aim(mode, dt, instant, t, camT);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.composer?.dispose();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) {
        for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose();
        x.dispose();
      }
    });
    this.renderer.dispose();
  }
}

type Stance = {
  lift: number;
  pitch: number;
  legSwing: number;
  armSwing: number;
  armRaise: number;
  crouch: number;
  /** Both legs bent forward (set in a stance). */
  squat: number;
  /** One knee down (kneel downs). */
  kneel: number;
};
/** Body angles for a pose; held is frames since the pose began (falls and cheers play out). */
function stance(pose: Pose, held: number, run: number, phase: number): Stance {
  const blend = Math.min(1, held / 8);
  const st: Stance = {
    lift: Math.abs(Math.sin(phase)) * 0.06 * run,
    pitch: run * 0.22,
    legSwing: Math.sin(phase) * 0.85 * run,
    armSwing: -Math.sin(phase) * 0.7 * run,
    armRaise: 0,
    crouch: 0,
    squat: 0,
    kneel: 0,
  };
  if (pose === 0)
    Object.assign(st, {
      lift: 0,
      crouch: 0.42,
      pitch: 0.75,
      legSwing: 0,
      armSwing: 0.6,
      squat: 0.9,
    });
  else if (pose === 2)
    Object.assign(st, {
      pitch: 1.42 * blend,
      legSwing: 0,
      armSwing: -0.6 * blend,
      lift: 0.12 * blend,
    });
  else if (pose === 3)
    Object.assign(st, {
      lift: Math.abs(Math.sin(held * 0.32)) * 0.45,
      armRaise: 2.8,
      pitch: -0.08,
      legSwing: 0.15,
      armSwing: 0,
    });
  else if (pose === 4)
    Object.assign(st, {
      lift: 0,
      crouch: 0.5 * blend,
      legSwing: 0.9 * blend,
      armSwing: 0,
      pitch: 0.1,
      kneel: 1.4 * blend,
    });
  return st;
}
function mixStance(a: Stance, b: Stance, w: number): Stance {
  const out = { ...b };
  for (const key of Object.keys(b) as (keyof Stance)[]) out[key] = a[key] + (b[key] - a[key]) * w;
  return out;
}
/** Numbers by position, so linemen wear 50s-70s and receivers 80s; steady for a team and slot. */
const NUMBER_POOLS: Record<string, [number, number][]> = {
  QB: [[1, 19]],
  RB: [[20, 39]],
  WR: [
    [1, 19],
    [80, 89],
  ],
  TE: [[80, 89]],
  OL: [[50, 79]],
  G: [[50, 79]],
  DL: [
    [90, 99],
    [50, 59],
  ],
  LB: [[40, 59]],
  CB: [[1, 39]],
  S: [[1, 39]],
  K: [[90, 99]],
  P: [[90, 99]],
};
function jersey(team: string, role: string, slot: number) {
  const pool = (NUMBER_POOLS[role] || [[1, 49]]).flatMap(([a, b]) =>
    Array.from({ length: b - a + 1 }, (_, i) => a + i),
  );
  let h = 2166136261;
  for (const ch of team + role) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return pool[(h + slot * 7) % pool.length];
}
let atlas: THREE.Texture | null = null;
function numberAtlas() {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = c.height = 640;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = "800 50px 'Arial Narrow', 'Roboto Condensed', Arial, sans-serif";
  for (let n = 0; n < 100; n++) {
    const label = String(n),
      x = (n % 10) * 64 + 32,
      y = Math.floor(n / 10) * 64 + 34,
      w = g.measureText(label).width;
    g.save();
    g.translate(x, y);
    if (w > 58) g.scale(58 / w, 1);
    g.fillText(label, 0, 0);
    g.restore();
  }
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.SRGBColorSpace;
  return atlas;
}
let glowTex: THREE.Texture | null = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!,
    grad = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,248,230,1)');
  grad.addColorStop(0.25, 'rgba(255,240,210,0.45)');
  grad.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

let blob: THREE.Texture | null = null;
function blobTexture() {
  if (blob) return blob;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!,
    grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.85)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  blob = new THREE.CanvasTexture(c);
  return blob;
}

/** A first guess at the right tier before any frames have been timed. */
export function guessTier(gl?: WebGLRenderingContext | WebGL2RenderingContext | null): Tier {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 4,
    memory = nav.deviceMemory || 8,
    coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches,
    small = Math.min(screen.width, screen.height) < 600;
  let renderer = '';
  try {
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl && ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  } catch {
    // Some browsers block the renderer string; the other signals still apply.
  }
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(renderer)) return 'low';
  if (memory <= 2 || (coarse && cores <= 4)) return 'low';
  if (coarse || small || memory <= 4) return 'medium';
  return 'high';
}
