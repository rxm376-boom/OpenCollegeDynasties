// The other buildings on campus and the grounds around them. Each building grows with its level.
import * as THREE from 'three';
import * as T from './textures';
import { box, solid, instanced, merge } from './geo';

type Mats = ReturnType<typeof mats>;
function mats(b: T.Brand) {
  const brick = T.brickTexture('#8f5039', 12);
  brick.repeat.set(1 / 4, 1 / 4);
  return {
    glass: T.glassMaterial(11, 0.07),
    brick: new THREE.MeshStandardMaterial({ map: brick, roughness: 0.88 }),
    stone: new THREE.MeshStandardMaterial({ color: '#e4ddcf', roughness: 0.75 }),
    white: new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.55 }),
    panel: new THREE.MeshStandardMaterial({
      color: new THREE.Color(b.primary).lerp(new THREE.Color('#ffffff'), 0.05),
      roughness: 0.45,
      metalness: 0.5,
    }),
    accent: new THREE.MeshStandardMaterial({ color: T.accent(b), roughness: 0.45, metalness: 0.3 }),
    metal: new THREE.MeshStandardMaterial({ color: '#c4c9cf', roughness: 0.4, metalness: 0.75 }),
    roof: new THREE.MeshStandardMaterial({ color: '#5d6168', roughness: 0.8 }),
    window: new THREE.MeshStandardMaterial({
      color: '#2a3340',
      roughness: 0.15,
      metalness: 0.7,
      emissive: new THREE.Color('#2a1e10'),
    }),
  };
}

/** A flat roof: membrane, a parapet line and a few rooftop units. */
function roofCap(w: number, d: number, y: number, seed: number) {
  const g = new THREE.Group(),
    rand = T.rng(seed);
  g.add(
    solid(
      box(w - 0.8, 0.2, d - 0.8, 0, y + 0.1, 0),
      new THREE.MeshStandardMaterial({ color: '#8e9196', roughness: 0.9 }),
    ),
  );
  const units: { matrix: THREE.Matrix4 }[] = [];
  const n = Math.max(2, Math.round((w * d) / 500));
  for (let i = 0; i < n; i++)
    units.push({
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3((rand() - 0.5) * (w - 8), y + 0.9, (rand() - 0.5) * (d - 8)),
        new THREE.Quaternion(),
        new THREE.Vector3(2 + rand() * 4, 1.4, 2 + rand() * 3),
      ),
    });
  g.add(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#b9bcc0', roughness: 0.6, metalness: 0.4 }),
      units,
    ),
  );
  return g;
}

/** A glass face for one side of a box, with its panes sized to meters. */
function glassFace(M: Mats, w: number, h: number, rotY: number, x: number, y: number, z: number) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 8, (uv.getY(i) * h) / 7);
  const m = new THREE.Mesh(g, M.glass);
  m.rotation.y = rotY;
  m.position.set(x, y, z);
  return m;
}

function sign(b: T.Brand, line: string, w: number) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, w * 0.156),
    new THREE.MeshStandardMaterial({ map: T.signTexture(b, line), roughness: 0.5 }),
  );
  return m;
}

/** Punched windows across a wall: rows of floors, columns of bays. */
function windows(
  M: Mats,
  w: number,
  floors: number,
  floorH: number,
  bay: number,
  rotY: number,
  x: number,
  z: number,
  y0 = 1.2,
) {
  const items: { matrix: THREE.Matrix4 }[] = [],
    q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    along = new THREE.Vector3(1, 0, 0).applyQuaternion(q),
    out = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  for (let f = 0; f < floors; f++)
    for (let s = -w / 2 + bay / 2; s < w / 2; s += bay)
      items.push({
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(x, y0 + f * floorH + floorH * 0.45, z)
            .addScaledVector(along, s)
            .addScaledVector(out, 0.06),
          q,
          new THREE.Vector3(bay * 0.55, floorH * 0.55, 0.2),
        ),
      });
  return instanced(new THREE.BoxGeometry(1, 1, 1), M.window, items, false);
}

/** The indoor practice facility: a barrel-vaulted field house with an office wing. */
export function buildTraining(b: T.Brand, level: number) {
  const M = mats(b),
    g = new THREE.Group(),
    L = 130 + level * 6,
    W = 74,
    wall = 10;
  g.name = 'training';
  // long walls: metal panel below a glass clerestory
  for (const z of [-W / 2, W / 2]) {
    g.add(solid(box(L, wall, 0.6, 0, wall / 2, z), M.metal));
    g.add(glassFace(M, L - 2, 3.2, z > 0 ? 0 : Math.PI, 0, wall - 2, z + Math.sign(z) * 0.32));
    g.add(solid(box(L, 1.6, 0.7, 0, 3.2, z + Math.sign(z) * 0.05), M.panel));
  }
  // the vault
  const vault = new THREE.CylinderGeometry(1, 1, L, 64, 1, true, 0, Math.PI);
  vault.rotateZ(Math.PI / 2);
  vault.scale(1, 0.5, 1);
  const roofT = T.seamTexture('#d4d8dc');
  roofT.repeat.set(30, 12);
  vault.scale(1, W / 2, W / 2);
  vault.translate(0, wall, 0);
  g.add(
    solid(
      vault,
      new THREE.MeshStandardMaterial({
        map: roofT,
        roughness: 0.4,
        metalness: 0.8,
        side: THREE.DoubleSide,
      }),
    ),
  );
  // gable ends: glass under the arch with a band of the school's color
  for (const x of [-L / 2, L / 2]) {
    const shape = new THREE.Shape();
    shape.moveTo(-W / 2, 0);
    shape.lineTo(-W / 2, wall);
    for (let i = 0; i <= 32; i++) {
      const a = Math.PI - (i / 32) * Math.PI;
      shape.lineTo(Math.cos(a) * (W / 2), wall + Math.sin(a) * (W / 4));
    }
    shape.lineTo(W / 2, 0);
    const gg = new THREE.ShapeGeometry(shape, 8);
    const uv = gg.getAttribute('uv'),
      pos = gg.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 8, pos.getY(i) / 7);
    const m = new THREE.Mesh(gg, M.glass);
    m.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2;
    m.position.set(x, 0, 0);
    g.add(m);
    const band = solid(box(1, 3, W + 1, x, wall + 1.5, 0), M.panel);
    g.add(band);
    const s = sign(b, b.name, 34);
    s.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2;
    s.position.set(x + Math.sign(x) * 0.6, wall + 1.5, 0);
    g.add(s);
  }
  // office wing at the west end: brick, three floors, more with each level
  const floors = 2 + level,
    wingW = 34,
    wx = -L / 2 - wingW / 2;
  g.add(solid(box(wingW, floors * 4.2 + 1, W - 10, wx, (floors * 4.2 + 1) / 2, 0), M.brick));
  g.add(windows(M, W - 14, floors, 4.2, 3.4, -Math.PI / 2, wx - wingW / 2, 0));
  g.add(windows(M, wingW - 4, floors, 4.2, 3.4, 0, wx, (W - 10) / 2));
  g.add(windows(M, wingW - 4, floors, 4.2, 3.4, Math.PI, wx, -(W - 10) / 2));
  g.add(solid(box(wingW + 1, 0.8, W - 9, wx, floors * 4.2 + 1.4, 0), M.stone));
  const cap = roofCap(wingW, W - 10, floors * 4.2 + 1.8, 5);
  cap.position.x = wx;
  g.add(cap);
  const s = sign(b, 'Football', 24);
  s.rotation.y = -Math.PI / 2;
  s.position.set(wx - wingW / 2 - 0.3, floors * 4.2 - 2, 0);
  g.add(s);
  return g;
}

/** The strength and nutrition center: glass with fins in the school's colors. */
export function buildStrength(b: T.Brand, level: number) {
  const M = mats(b),
    g = new THREE.Group(),
    W = 52 + level * 8,
    D = 32,
    H = 4.4 * (2 + Math.min(level, 2));
  g.name = 'strength';
  g.add(solid(box(W, H, D, 0, H / 2, 0), M.white));
  for (const [rot, x, z, w] of [
    [0, 0, D / 2 + 0.05, W - 2],
    [Math.PI, 0, -D / 2 - 0.05, W - 2],
    [Math.PI / 2, W / 2 + 0.05, 0, D - 2],
    [-Math.PI / 2, -W / 2 - 0.05, 0, D - 2],
  ] as const)
    g.add(glassFace(M, w, H - 2, rot, x, H / 2, z));
  // a cantilevered top floor in the school's color
  g.add(solid(box(W + 8, 4.6, D + 4, 3, H + 2.3, 0), M.panel));
  g.add(glassFace(M, W + 6, 2.4, 0, 3, H + 2.3, (D + 4) / 2 + 0.05));
  g.add(glassFace(M, W + 6, 2.4, Math.PI, 3, H + 2.3, -(D + 4) / 2 - 0.05));
  // fins
  const fins: { matrix: THREE.Matrix4 }[] = [];
  for (let x = -W / 2 + 2; x <= W / 2 - 2; x += 2.6)
    for (const z of [D / 2 + 0.7, -D / 2 - 0.7])
      fins.push({
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(x, H / 2, z),
          new THREE.Quaternion(),
          new THREE.Vector3(0.3, H, 1.2),
        ),
      });
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.accent, fins));
  g.add(solid(box(W + 9, 0.6, D + 5, 3, H + 4.9, 0), M.white));
  g.add(roofCap(W + 8, D + 4, H + 5.2, 3));
  const s = sign(b, 'Strength and Nutrition', 30);
  s.position.set(3, H + 2.3, (D + 4) / 2 + 0.2);
  g.add(s);
  return g;
}

/** The basketball practice facility: a metal box with a glass base and the school's sign. */
export function buildPractice(b: T.Brand, level: number) {
  const M = mats(b),
    g = new THREE.Group(),
    W = 48 + level * 6,
    D = 38,
    H = 15;
  g.name = 'practice';
  g.add(solid(box(W, H, D, 0, H / 2, 0), M.panel));
  g.add(glassFace(M, W - 2, 5, 0, 0, 3.2, D / 2 + 0.05));
  g.add(glassFace(M, W - 2, 5, Math.PI, 0, 3.2, -D / 2 - 0.05));
  g.add(solid(box(W + 0.4, 0.8, D + 0.4, 0, 6.2, 0), M.accent));
  g.add(solid(box(W + 0.6, 0.6, D + 0.6, 0, H + 0.3, 0), M.metal));
  g.add(roofCap(W, D, H + 0.6, 4));
  const s = sign(b, 'Basketball', 26);
  s.position.set(0, 10.5, D / 2 + 0.1);
  g.add(s);
  return g;
}

/** The academic center: brick, white columns and a pediment. */
export function buildAcademic(b: T.Brand, level: number) {
  const M = mats(b),
    g = new THREE.Group(),
    W = 64 + level * 10,
    D = 30,
    floors = 3,
    H = floors * 4.4 + 1.2;
  g.name = 'academic';
  g.add(solid(box(W, H, D, 0, H / 2, 0), M.brick));
  g.add(solid(box(W + 1, 1.0, D + 1, 0, H + 0.5, 0), M.stone));
  g.add(roofCap(W, D, H + 1, 6));
  g.add(solid(box(W + 1, 1.2, D + 1, 0, 0.6, 0), M.stone));
  g.add(windows(M, W - 4, floors, 4.4, 3.6, 0, 0, D / 2));
  g.add(windows(M, W - 4, floors, 4.4, 3.6, Math.PI, 0, -D / 2));
  // portico
  const cols: { matrix: THREE.Matrix4 }[] = [];
  for (let i = 0; i < 6; i++)
    cols.push({ matrix: new THREE.Matrix4().makeTranslation(-11 + i * 4.4, H / 2, D / 2 + 4) });
  g.add(instanced(new THREE.CylinderGeometry(0.75, 0.85, H, 20).scale(1, 1, 1), M.white, cols));
  g.add(solid(box(26, 1.2, 7, 0, H + 0.6, D / 2 + 3.5), M.white));
  const ped = new THREE.Shape();
  ped.moveTo(-13.5, 0);
  ped.lineTo(13.5, 0);
  ped.lineTo(0, 5.2);
  ped.closePath();
  const pg = new THREE.ExtrudeGeometry(ped, { depth: 7.5, bevelEnabled: false });
  pg.translate(0, H + 1.2, D / 2 - 0.2);
  g.add(solid(pg, M.white));
  const logo = new THREE.Mesh(
    new THREE.CircleGeometry(1.8, 32),
    new THREE.MeshStandardMaterial({ map: T.logoTexture(b), transparent: true }),
  );
  logo.position.set(0, H + 3, D / 2 + 7.35);
  g.add(logo);
  g.add(solid(box(30, 0.8, 12, 0, 0.4, D / 2 + 4), M.stone));
  return g;
}

// ---- grounds ---------------------------------------------------------------------------------
export type Rect = { x: number; z: number; w: number; d: number; rot?: number };

export function buildGround(size: number) {
  const t = T.lawnTexture();
  t.repeat.set(size / 16, size / 16);
  const geo = new THREE.PlaneGeometry(size, size, 220, 220);
  geo.rotateX(-Math.PI / 2);
  // broad patches: greener, drier and darker ground so the lawn never looks like one carpet
  const pos = geo.getAttribute('position'),
    col: number[] = [],
    n = (x: number, z: number) =>
      Math.sin(x * 0.011 + Math.sin(z * 0.007) * 2) * 0.5 +
      Math.sin(z * 0.013 + Math.cos(x * 0.006) * 2) * 0.35 +
      Math.sin((x + z) * 0.031) * 0.15;
  for (let i = 0; i < pos.count; i++) {
    const v = n(pos.getX(i), pos.getZ(i)),
      k = 0.86 + v * 0.12;
    col.push(k * (1 + Math.max(0, v) * 0.1), k, k * (1 - Math.max(0, v) * 0.12));
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const ground = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ map: t, roughness: 1, vertexColors: true }),
  );
  ground.receiveShadow = true;
  return ground;
}

/** A plain campus building: brick, rows of windows and a slate roof. */
export function buildHall(b: T.Brand, w: number, d: number, floors: number, seed: number) {
  const M = mats(b),
    g = new THREE.Group(),
    H = floors * 4 + 1;
  const rand = T.rng(seed);
  const tone = ['#7d3e2c', '#8d5a3f', '#a0705a', '#6e3a2c'][Math.floor(rand() * 4)];
  const bt = T.brickTexture(tone, seed);
  bt.repeat.set(1 / 4, 1 / 4);
  const brick = new THREE.MeshStandardMaterial({ map: bt, roughness: 0.9 });
  g.add(solid(box(w, H, d, 0, H / 2, 0), brick));
  g.add(solid(box(w + 0.6, 0.6, d + 0.6, 0, H, 0), M.stone));
  g.add(windows(M, w - 3, floors, 4, 3.2, 0, 0, d / 2));
  g.add(windows(M, w - 3, floors, 4, 3.2, Math.PI, 0, -d / 2));
  g.add(windows(M, d - 3, floors, 4, 3.2, Math.PI / 2, w / 2, 0));
  g.add(windows(M, d - 3, floors, 4, 3.2, -Math.PI / 2, -w / 2, 0));
  const roof = new THREE.Shape();
  roof.moveTo(-d / 2 - 0.6, 0);
  roof.lineTo(d / 2 + 0.6, 0);
  roof.lineTo(0, d * 0.32);
  roof.closePath();
  const rg = new THREE.ExtrudeGeometry(roof, { depth: w + 0.6, bevelEnabled: false });
  rg.translate(0, 0, -(w + 0.6) / 2);
  rg.rotateY(Math.PI / 2);
  rg.translate(0, H + 0.3, 0);
  g.add(solid(rg, new THREE.MeshStandardMaterial({ color: '#4a4f57', roughness: 0.75 })));
  return g;
}

/** A road: asphalt, curbs and a dashed center line. */
export function buildRoad(a: THREE.Vector2, c: THREE.Vector2, width = 14) {
  const g = new THREE.Group(),
    len = a.distanceTo(c),
    ang = Math.atan2(c.y - a.y, c.x - a.x);
  const t = T.asphaltTexture();
  t.repeat.set(len / 10, width / 10);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(len, width),
    new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }),
  );
  road.rotation.x = -Math.PI / 2;
  road.receiveShadow = true;
  road.position.y = 0.05;
  g.add(road);
  const dashes: { matrix: THREE.Matrix4 }[] = [];
  for (let s = -len / 2 + 2; s < len / 2 - 2; s += 9)
    dashes.push({
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(s, 0.07, 0),
        new THREE.Quaternion(),
        new THREE.Vector3(4, 1, 0.2),
      ),
    });
  g.add(
    instanced(
      new THREE.BoxGeometry(1, 0.02, 1),
      new THREE.MeshStandardMaterial({ color: '#e8c33b', roughness: 0.6 }),
      dashes,
      false,
    ),
  );
  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(
      new THREE.BoxGeometry(len, 0.25, 3),
      new THREE.MeshStandardMaterial({ color: '#c9c4ba', roughness: 0.9 }),
    );
    walk.position.set(0, 0.12, side * (width / 2 + 1.6));
    walk.receiveShadow = true;
    g.add(walk);
  }
  g.position.set((a.x + c.x) / 2, 0, (a.y + c.y) / 2);
  g.rotation.y = -ang;
  return g;
}

/** A parking lot with stall lines and cars. */
export function buildParking(r: Rect, fill: number, seed: number) {
  const g = new THREE.Group();
  const t = T.asphaltTexture();
  t.repeat.set(r.w / 10, r.d / 10);
  const lot = new THREE.Mesh(
    new THREE.PlaneGeometry(r.w, r.d),
    new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }),
  );
  lot.rotation.x = -Math.PI / 2;
  lot.position.y = 0.04;
  lot.receiveShadow = true;
  g.add(lot);
  const lines: { matrix: THREE.Matrix4 }[] = [],
    cars: { matrix: THREE.Matrix4; color: THREE.Color }[] = [],
    rand = T.rng(seed);
  const palette = [
    '#e9e9e9',
    '#1d1f23',
    '#7d8288',
    '#9aa1a8',
    '#2c3e57',
    '#7a1f1f',
    '#d8d4cc',
    '#3c4b3a',
    '#b0b5ba',
  ];
  for (let z = -r.d / 2 + 6; z < r.d / 2 - 5; z += 16)
    for (const side of [-1, 1]) {
      const zz = z + side * 2.75;
      for (let x = -r.w / 2 + 3; x < r.w / 2 - 2.6; x += 2.7) {
        lines.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(x - 1.35, 0.06, zz),
            new THREE.Quaternion(),
            new THREE.Vector3(0.12, 1, 5.2),
          ),
        });
        if (rand() < fill) {
          const q = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            Math.PI / 2 + (rand() - 0.5) * 0.08 + (side < 0 ? Math.PI : 0),
          );
          cars.push({
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(x + (rand() - 0.5) * 0.3, 0, zz + side * 0.2),
              q,
              new THREE.Vector3(1, 1, 1),
            ),
            color: new THREE.Color(palette[Math.floor(rand() * palette.length)]),
          });
        }
      }
    }
  g.add(
    instanced(
      new THREE.BoxGeometry(1, 0.02, 1),
      new THREE.MeshStandardMaterial({ color: '#f2f2f2' }),
      lines,
      false,
    ),
  );
  const car = merge([box(1.85, 0.75, 4.5, 0, 0.62, 0), box(1.6, 0.6, 2.4, 0, 1.28, -0.2)]);
  const carMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.6 });
  g.add(instanced(car, carMat, cars));
  g.position.set(r.x, 0, r.z);
  g.rotation.y = r.rot ?? 0;
  return g;
}

/** Outdoor practice fields with light poles. */
export function buildPracticeFields(b: T.Brand, count: number) {
  const g = new THREE.Group(),
    tex = T.practiceFieldTexture(b);
  for (let i = 0; i < count; i++) {
    const f = new THREE.Mesh(
      new THREE.PlaneGeometry(T.TURF.w, T.TURF.h),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }),
    );
    f.rotation.x = -Math.PI / 2;
    f.position.set(0, 0.05, i * (T.TURF.h + 8));
    f.receiveShadow = true;
    g.add(f);
    for (const [x, z] of [
      [-48, -T.TURF.h / 2 - 2],
      [48, -T.TURF.h / 2 - 2],
      [-48, T.TURF.h / 2 + 2],
      [48, T.TURF.h / 2 + 2],
    ]) {
      const pole = solid(
        new THREE.CylinderGeometry(0.3, 0.45, 24, 8),
        new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.6, roughness: 0.4 }),
      );
      pole.position.set(x, 12, z + i * (T.TURF.h + 8));
      g.add(pole);
      g.add(
        solid(
          box(4, 2, 0.6, x, 24, z + i * (T.TURF.h + 8)),
          new THREE.MeshStandardMaterial({ color: '#2a2d31' }),
        ),
      );
    }
  }
  return g;
}

/** Trees in groves and along streets, kept off the buildings, roads and lots. */
export function buildTrees(
  count: number,
  area: number,
  avoid: Rect[],
  seed: number,
  lines: [number, number, number, number][] = [],
) {
  const rand = T.rng(seed),
    trunks: { matrix: THREE.Matrix4 }[] = [],
    crowns: { matrix: THREE.Matrix4; color: THREE.Color }[] = [],
    pines: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
  const clear = (x: number, z: number) =>
    avoid.every((r) => {
      const c = Math.cos(-(r.rot ?? 0)),
        s = Math.sin(-(r.rot ?? 0)),
        dx = x - r.x,
        dz = z - r.z,
        lx = dx * c - dz * s,
        lz = dx * s + dz * c;
      return Math.abs(lx) > r.w / 2 + 2 || Math.abs(lz) > r.d / 2 + 2;
    });
  const greens = ['#3d5f2a', '#48692f', '#355526', '#567a35', '#6b7f31', '#2f4d24', '#7a7a2e'];
  const tree = (x: number, z: number, scale = 1) => {
    const h = (8 + rand() * 9) * scale;
    if (rand() < 0.18) {
      const col = new THREE.Color(['#2d4a2c', '#334f2e', '#28432a'][Math.floor(rand() * 3)]);
      for (let k = 0; k < 3; k++)
        pines.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(x, h * (0.25 + k * 0.22), z),
            new THREE.Quaternion(),
            new THREE.Vector3(h * (0.24 - k * 0.05), h * 0.42, h * (0.24 - k * 0.05)),
          ),
          color: col.clone().multiplyScalar(0.9 + rand() * 0.2),
        });
      trunks.push({
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(x, h * 0.15, z),
          new THREE.Quaternion(),
          new THREE.Vector3(0.35, h * 0.3, 0.35),
        ),
      });
      return;
    }
    const r = h * (0.3 + rand() * 0.12);
    trunks.push({
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(x, h * 0.3, z),
        new THREE.Quaternion(),
        new THREE.Vector3(0.4 * scale, h * 0.6, 0.4 * scale),
      ),
    });
    const col = new THREE.Color(greens[Math.floor(rand() * greens.length)]);
    const blobs = 5 + Math.floor(rand() * 3);
    for (let k = 0; k < blobs; k++) {
      const a = rand() * Math.PI * 2,
        rr = r * (0.45 + rand() * 0.3),
        off = r * 0.55 * Math.sqrt(rand());
      crowns.push({
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(
            x + Math.cos(a) * off,
            h * 0.62 + (rand() - 0.3) * r * 0.7,
            z + Math.sin(a) * off,
          ),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(), rand() * 6, rand())),
          new THREE.Vector3(rr, rr * 0.85, rr),
        ),
        color: col.clone().multiplyScalar(0.8 + rand() * 0.35),
      });
    }
  };
  // groves
  let n = 0;
  for (let tries = 0; n < count && tries < count * 20; tries++) {
    const cx = (rand() - 0.5) * area,
      cz = (rand() - 0.5) * area,
      size = 4 + Math.floor(rand() * 14),
      spread = 10 + rand() * 26;
    for (let k = 0; k < size && n < count; k++) {
      const x = cx + (rand() + rand() - 1) * spread,
        z = cz + (rand() + rand() - 1) * spread;
      if (!clear(x, z)) continue;
      tree(x, z);
      n++;
    }
  }
  // street trees
  for (const [x0, z0, x1, z1] of lines) {
    const len = Math.hypot(x1 - x0, z1 - z0),
      nx = -(z1 - z0) / len,
      nz = (x1 - x0) / len;
    for (let s = 6; s < len - 6; s += 16)
      for (const side of [-1, 1]) {
        const x = x0 + ((x1 - x0) * s) / len + nx * side * 13,
          z = z0 + ((z1 - z0) * s) / len + nz * side * 13;
        if (clear(x, z)) tree(x, z, 0.85);
      }
  }
  const g = new THREE.Group();
  g.add(
    instanced(
      new THREE.CylinderGeometry(0.6, 1, 1, 7),
      new THREE.MeshStandardMaterial({ color: '#4b3a2a', roughness: 1 }),
      trunks,
    ),
  );
  const crownG = new THREE.IcosahedronGeometry(1, 2);
  const p = crownG.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const h = Math.sin(p.getX(i) * 12.9898 + p.getY(i) * 78.233 + p.getZ(i) * 37.719) * 43758.5453,
      k = 0.86 + (h - Math.floor(h)) * 0.28;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  crownG.computeVertexNormals();
  g.add(instanced(crownG, new THREE.MeshStandardMaterial({ roughness: 0.9 }), crowns));
  g.add(
    instanced(
      new THREE.ConeGeometry(1, 1, 9),
      new THREE.MeshStandardMaterial({ roughness: 0.9 }),
      pines,
    ),
  );
  return g;
}
