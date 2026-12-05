// Puts a school's campus together and renders it: daylight over the grounds, or the arena's
// lights over the court. Stills only; nothing moves.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { CampusSpec } from './spec';
import type { Brand } from './textures';
import { buildStadium } from './stadium';
import { buildArenaExterior, buildArenaInterior } from './arena';
import * as B from './buildings';

export type Shot = {
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
  /** Where the sun's shadows need detail, and how wide an area. */
  focus: [number, number];
  span: number;
};

/** Where everything stands on campus, in meters from the stadium's center. */
export const LAYOUT = {
  arena: { x: -30, z: 290 },
  practice: { x: 78, z: 300 },
  strength: { x: 245, z: 252 },
  training: { x: 335, z: 30, rot: Math.PI / 2 },
  fields: { x: 470, z: -20 },
  academic: { x: -300, z: 205, rot: Math.PI },
};

function renderer(canvas: HTMLCanvasElement, w: number, h: number, dpr: number) {
  const r = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  r.setPixelRatio(dpr);
  r.setSize(w, h, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.62;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  return r;
}

function composer(
  r: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  w: number,
  h: number,
  dpr: number,
  ao: { radius: number; scale: number; distance: number },
) {
  const target = new THREE.WebGLRenderTarget(w * dpr, h * dpr, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const c = new EffectComposer(r, target);
  c.setPixelRatio(dpr);
  c.setSize(w, h);
  c.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, w * dpr, h * dpr);
  gtao.updateGtaoMaterial({
    radius: ao.radius,
    distanceExponent: 1.6,
    thickness: ao.distance,
    scale: ao.scale,
    samples: 16,
  });
  gtao.blendIntensity = 0.85;
  c.addPass(gtao);
  c.addPass(new OutputPass());
  return c;
}

/** The whole campus in daylight. */
export function campusView(
  canvas: HTMLCanvasElement,
  spec: CampusSpec,
  brand: Brand,
  w: number,
  h: number,
  dpr = 1,
) {
  const r = renderer(canvas, w, h, dpr),
    scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(35, w / h, 2, 9000);
  // sky and sun
  const sky = new Sky();
  sky.scale.setScalar(8000);
  const u = sky.material.uniforms;
  u.turbidity.value = 3.2;
  u.rayleigh.value = 1.1;
  u.mieCoefficient.value = 0.005;
  u.mieDirectionalG.value = 0.8;
  const elevation = THREE.MathUtils.degToRad(30),
    azimuth = THREE.MathUtils.degToRad(212);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
  u.sunPosition.value.copy(sunDir);
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(r);
  const skyScene = new THREE.Scene();
  const sky2 = new Sky();
  sky2.scale.setScalar(8000);
  Object.assign(sky2.material.uniforms.sunPosition.value, sunDir);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'] as const)
    sky2.material.uniforms[k].value = u[k].value;
  skyScene.add(sky2);
  scene.environment = pmrem.fromScene(skyScene, 0, 1, 20000).texture;
  scene.environmentIntensity = 0.32;
  scene.fog = new THREE.Fog('#aebdca', 900, 4200);
  const sun = new THREE.DirectionalLight('#ffe4bf', 4.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight('#bcd3f5', '#4d4434', 0.32));

  // the campus
  scene.add(B.buildGround(9000));
  if (spec.stadium) scene.add(buildStadium(spec, brand).group);
  const place = (o: THREE.Object3D, p: { x: number; z: number; rot?: number }) => {
    o.position.set(p.x, 0, p.z);
    o.rotation.y = p.rot ?? 0;
    scene.add(o);
  };
  place(buildArenaExterior(spec, brand), LAYOUT.arena);
  if (spec.practice) place(B.buildPractice(brand, spec.practice), LAYOUT.practice);
  if (spec.strength) place(B.buildStrength(brand, spec.strength), LAYOUT.strength);
  if (spec.training) place(B.buildTraining(brand, spec.training), LAYOUT.training);
  place(B.buildPracticeFields(brand, 2), LAYOUT.fields);
  if (spec.academic) place(B.buildAcademic(brand, spec.academic), LAYOUT.academic);
  const roads: [number, number, number, number][] = [
    [-700, -185, 800, -185],
    [-700, 180, 800, 180],
    [-225, -700, -225, 700],
    [200, -185, 200, 180],
    [395, 180, 395, 700],
  ];
  const lots: B.Rect[] = [
    { x: 0, z: -265, w: 320, d: 120 },
    { x: -330, z: -20, w: 150, d: 230 },
    { x: 330, z: -265, w: 220, d: 120 },
  ];
  for (const [x0, z0, x1, z1] of roads)
    scene.add(B.buildRoad(new THREE.Vector2(x0, z0), new THREE.Vector2(x1, z1)));
  lots.forEach((l, i) => scene.add(B.buildParking(l, 0.55, 40 + i)));
  const avoid: B.Rect[] = [
    { x: 0, z: 0, w: 330, d: 270 },
    { x: 150, z: 0, w: 80, d: 140 },
    { x: -30, z: 284, w: 190, d: 170 },
    { x: 78, z: 300, w: 66, d: 46 },
    { x: 248, z: 252, w: 84, d: 52 },
    { x: 335, z: 30, w: 82, d: 220 },
    { x: 470, z: 20, w: 140, d: 170 },
    { x: -300, z: 210, w: 100, d: 70 },
    ...lots,
    ...roads.map(([x0, z0, x1, z1]) => ({
      x: (x0 + x1) / 2,
      z: (z0 + z1) / 2,
      w: Math.abs(x1 - x0) + 22,
      d: Math.abs(z1 - z0) + 22,
    })),
  ];
  const halls: [number, number, number, number, number, number][] = [
    [-330, 300, 70, 26, 4, 0],
    [-430, 230, 26, 60, 3, 0],
    [-470, 360, 80, 24, 5, 0],
    [-330, 420, 56, 30, 4, 0],
    [-560, 120, 60, 22, 4, 0.3],
    [-520, 260, 28, 70, 3, 0],
    [-150, 420, 64, 26, 3, 0],
    [-90, 470, 90, 30, 5, 0],
    [60, 480, 50, 24, 4, 0],
    [190, 430, 70, 26, 4, 0],
    [300, 400, 40, 40, 3, 0],
    [-620, 380, 50, 26, 3, -0.2],
    [-400, -320, 70, 24, 3, 0],
    [-560, -150, 26, 60, 4, 0],
    [520, 300, 60, 26, 4, 0],
  ];
  halls.forEach(([x, z, hw, hd, f, rot], i) => {
    const hall = B.buildHall(brand, hw, hd, f, 90 + i);
    hall.position.set(x, 0, z);
    hall.rotation.y = rot;
    scene.add(hall);
    avoid.push({ x, z, w: hw + 6, d: hd + 6, rot });
  });
  scene.add(B.buildTrees(5200, 1500, avoid, 77, roads));

  const comp = composer(r, scene, camera, w, h, dpr, { radius: 6, scale: 1, distance: 6 });
  return {
    renderer: r,
    scene,
    camera,
    shoot(s: Shot) {
      camera.position.set(...s.position);
      camera.fov = s.fov ?? 35;
      camera.aspect = w / h;
      camera.lookAt(...s.target);
      camera.updateProjectionMatrix();
      const c = new THREE.Vector3(s.focus[0], 0, s.focus[1]);
      sun.target.position.copy(c);
      sun.position.copy(c).addScaledVector(sunDir, 900);
      const sc = sun.shadow.camera;
      sc.left = sc.bottom = -s.span / 2;
      sc.right = sc.top = s.span / 2;
      sc.near = 10;
      sc.far = 2000;
      sc.updateProjectionMatrix();
      sun.shadow.needsUpdate = true;
      comp.render();
    },
    dispose() {
      dispose(scene, r, pmrem);
    },
  };
}

/** Inside the arena, lit for a game. */
export function arenaView(
  canvas: HTMLCanvasElement,
  spec: CampusSpec,
  brand: Brand,
  w: number,
  h: number,
  dpr = 1,
) {
  const r = renderer(canvas, w, h, dpr),
    scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(40, w / h, 0.5, 600);
  r.toneMappingExposure = 0.85;
  scene.background = new THREE.Color('#07080a');
  const pmrem = new THREE.PMREMGenerator(r);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;
  const inside = buildArenaInterior(spec, brand);
  scene.add(inside.group);
  scene.add(new THREE.HemisphereLight('#d9dde6', '#3a3026', 0.35));
  const y = inside.ceilY - 4;
  for (const [x, z, shadow] of [
    [-16, 0, true],
    [16, 0, false],
    [0, -12, false],
    [0, 12, false],
    [-14, -10, false],
    [14, 10, false],
  ] as const) {
    const s = new THREE.SpotLight('#fff3e2', 60, 0, Math.PI / 4, 1, 1.2);
    s.position.set(x, y, z);
    s.target.position.set(x * 0.4, 0, z * 0.4);
    s.castShadow = shadow;
    s.shadow.mapSize.set(2048, 2048);
    s.shadow.bias = -0.0002;
    scene.add(s, s.target);
  }
  // a wash over the seats
  for (const [x, z] of [
    [-30, 0],
    [30, 0],
    [0, -24],
    [0, 24],
  ]) {
    const s = new THREE.SpotLight('#dfe6ff', 260, 0, Math.PI / 3.2, 0.9, 1.2);
    s.position.set(x * 0.3, y, z * 0.3);
    s.target.position.set(x, inside.upTop * 0.5, z);
    scene.add(s, s.target);
  }
  const comp = composer(r, scene, camera, w, h, dpr, { radius: 1.6, scale: 1, distance: 1.6 });
  return {
    renderer: r,
    scene,
    camera,
    shoot(s: Omit<Shot, 'focus' | 'span'>) {
      camera.position.set(...s.position);
      camera.fov = s.fov ?? 40;
      camera.lookAt(...s.target);
      camera.updateProjectionMatrix();
      comp.render();
    },
    dispose() {
      dispose(scene, r, pmrem);
    },
  };
}

/** Frees a view's GPU memory and its context once its picture is taken. */
function dispose(scene: THREE.Scene, r: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator) {
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of ([] as THREE.Material[]).concat(m.material ?? []))
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
    for (const mat of ([] as THREE.Material[]).concat(m.material ?? [])) mat.dispose();
  });
  scene.environment?.dispose();
  pmrem.dispose();
  r.dispose();
  r.forceContextLoss();
}

/** The camera shots the game takes of a campus. */
export const SHOTS = {
  /** The stadium from above its south-east corner, the campus behind it. */
  stadium: { position: [230, 170, -250], target: [0, 10, 0], fov: 38, focus: [20, 0], span: 360 },
  /** The whole campus. */
  campus: {
    position: [430, 300, -520],
    target: [30, 0, 120],
    fov: 36,
    focus: [60, 100],
    span: 1100,
  },
  /** The arena on its plaza. */
  arena: { position: [40, 45, 150], target: [-30, 14, 270], fov: 40, focus: [0, 280], span: 300 },
  /** The court from the corner of the lower bowl. */
  court: { position: [6, 16, -33], target: [0, 7, 0], fov: 56 },
  /** Each part of the stadium from high across the field, so its stands and deck face the camera. */
  'stadium-south': {
    position: [60, 125, 190],
    target: [0, 22, -70],
    fov: 40,
    focus: [0, -40],
    span: 380,
  },
  'stadium-north': {
    position: [-60, 125, -190],
    target: [0, 22, 70],
    fov: 40,
    focus: [0, 40],
    span: 380,
  },
  'stadium-east': {
    position: [-190, 115, -70],
    target: [90, 22, 0],
    fov: 40,
    focus: [40, 0],
    span: 380,
  },
  'stadium-west': {
    position: [190, 115, 70],
    target: [-90, 22, 0],
    fov: 40,
    focus: [-40, 0],
    span: 380,
  },
  /** Each part of the arena from the stands across the court. */
  'court-south': { position: [-4, 17, 31], target: [0, 9, -16], fov: 56 },
  'court-north': { position: [4, 17, -31], target: [0, 9, 16], fov: 56 },
  'court-east': { position: [-36, 17, -5], target: [22, 9, 0], fov: 56 },
  'court-west': { position: [36, 17, 5], target: [-22, 9, 0], fov: 56 },
} satisfies Record<string, Shot | Omit<Shot, 'focus' | 'span'>>;
