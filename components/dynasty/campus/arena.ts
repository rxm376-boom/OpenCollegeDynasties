// The basketball arena: its outside on the campus, and its inside around the court.
import * as THREE from 'three';
import type { CampusSpec, StandZone } from './spec';
import * as T from './textures';
import { BASKET, COURTSIDE, HOOP_X, RIM_HEIGHT } from '../../../lib/dynasty/live/hoops';
import { RoundedRect, pathStrip, box, solid, instanced, beam, merge, sideFrame } from './geo';
import { ZONE_LIST, ZONE_RANGE, zoneAt, worn, crowdOf, FAN } from './crowd';
import { buildCrowdCards } from './crowd-cards';

/** Footprint of the arena on campus: an ellipse with these half axes. */
export const ARENA = { a: 62, b: 48, wall: 25 };

function repeatOf(t: THREE.Texture, x: number, y: number) {
  const c = t.clone();
  c.repeat.set(x, y);
  c.needsUpdate = true;
  return c;
}

/** The arena seen from outside: stone base, a band of glass, a metal crown and a domed roof. */
export function buildArenaExterior(spec: CampusSpec, b: T.Brand) {
  const g = new THREE.Group();
  g.name = 'arena';
  const { a, b: bb, wall } = ARENA,
    per = 2 * Math.PI * Math.sqrt((a * a + bb * bb) / 2);
  const ring = (h: number, y: number, mat: THREE.Material, r = 1, open = true) => {
    const geo = new THREE.CylinderGeometry(1, 1, h, 128, 1, open);
    geo.scale(a * r, 1, bb * r);
    geo.translate(0, y + h / 2, 0);
    const m = solid(geo, mat);
    g.add(m);
    return m;
  };
  const stone = new THREE.MeshStandardMaterial({
    map: repeatOf(T.concreteTexture(9, 168), per / 6, 1),
    roughness: 0.85,
  });
  const glassM = T.glassMaterial(5, 0.08, per / 8, 12 / 7);
  const panel = new THREE.MeshStandardMaterial({
    color: new THREE.Color(b.primary).lerp(new THREE.Color('#ffffff'), 0.06),
    roughness: 0.45,
    metalness: 0.55,
  });
  const accentM = new THREE.MeshStandardMaterial({
    color: T.accent(b),
    roughness: 0.4,
    metalness: 0.4,
  });
  ring(6, 0, stone, 1, false);
  ring(12, 6, glassM, 0.985);
  ring(7, 18, panel, 1.012);
  ring(0.9, 20.6, accentM, 1.02);
  // mullions over the glass
  const fins: { matrix: THREE.Matrix4 }[] = [];
  for (let k = 0; k < 96; k++) {
    const t = (k / 96) * Math.PI * 2,
      x = Math.cos(t) * a,
      z = Math.sin(t) * bb,
      n = new THREE.Vector2(Math.cos(t) / a, Math.sin(t) / bb).normalize();
    fins.push({
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(x, 12, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(n.x, n.y)),
        new THREE.Vector3(0.35, 12, 1.0),
      ),
    });
  }
  g.add(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#c7ccd2', metalness: 0.7, roughness: 0.35 }),
      fins,
    ),
  );
  // the dome
  const roofTex = T.seamTexture('#c3c8ce');
  const roofG = new THREE.SphereGeometry(1, 128, 32, 0, Math.PI * 2, 0, Math.PI / 2);
  roofG.scale(a + 1.5, 11, bb + 1.5);
  roofG.translate(0, wall, 0);
  g.add(
    solid(
      roofG,
      new THREE.MeshStandardMaterial({
        map: repeatOf(roofTex, 40, 6),
        roughness: 0.42,
        metalness: 0.75,
      }),
    ),
  );
  const fascia = new THREE.TorusGeometry(1, 0.012, 8, 160);
  fascia.rotateX(Math.PI / 2);
  fascia.scale(a + 1.6, 40, bb + 1.6);
  fascia.translate(0, wall, 0);
  g.add(solid(fascia, panel));
  // the entrance pavilion on the south side, with the school's sign
  const pav = new THREE.Group();
  pav.position.set(0, 0, -bb + 2);
  const pg = new THREE.PlaneGeometry(44, 13);
  const puv = pg.getAttribute('uv');
  for (let i = 0; i < puv.count; i++) puv.setXY(i, puv.getX(i) * 5.5, puv.getY(i) * (13 / 7));
  const front = new THREE.Mesh(pg, T.glassMaterial(7, 0.1));
  front.rotation.y = Math.PI;
  front.position.set(0, 7.5, -12.02);
  pav.add(front);
  pav.add(solid(box(46, 1.2, 14, 0, 14.6, -5), panel));
  pav.add(solid(box(46, 1, 14, 0, 0.5, -5), stone));
  for (const x of [-22.6, 22.6]) pav.add(solid(box(0.8, 14, 14, x, 7, -5), panel));
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 6.25),
    new THREE.MeshStandardMaterial({ map: T.signTexture(b, b.name), roughness: 0.5 }),
  );
  sign.rotation.y = Math.PI;
  sign.position.set(0, 19, -12.2);
  pav.add(sign);
  pav.add(solid(box(42, 6.6, 0.3, 0, 19, -12), panel));
  // a canopy over the doors
  pav.add(solid(box(30, 0.5, 6, 0, 5.2, -15), panel));
  // a bigger concourse and recruit lounge widen the pavilion
  pav.scale.x = 0.75 + 0.1 * spec.arena.concourse + 0.08 * spec.arena.lounge;
  g.add(pav);
  // banners on the glass
  const bannerM = new THREE.MeshStandardMaterial({
    map: T.bannerTexture(b),
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  const banners: THREE.BufferGeometry[] = [];
  for (const t of [0.12, 0.28, 0.72, 0.88, 1.12, 1.38, 1.62, 1.88]) {
    const ang = t * Math.PI,
      x = Math.cos(ang) * (a + 0.3),
      z = Math.sin(ang) * (bb + 0.3);
    if (Math.abs(x) < 28 && z < 0) continue;
    const n = new THREE.Vector2(Math.cos(ang) / a, Math.sin(ang) / bb).normalize(),
      bg = new THREE.PlaneGeometry(3.6, 10.8);
    bg.rotateY(Math.atan2(n.x, n.y));
    bg.translate(x + n.x * 0.6, 12.5, z + n.y * 0.6);
    banners.push(bg);
  }
  g.add(solid(merge(banners), bannerM));
  // the plaza around it
  const plazaT = T.pavingTexture();
  plazaT.repeat.set(30, 30);
  const plaza = new THREE.Mesh(
    (() => {
      const geo = new THREE.CircleGeometry(1, 96);
      geo.rotateX(-Math.PI / 2);
      geo.scale(a + 26, 1, bb + 30);
      geo.translate(0, 0.04, -6);
      return geo;
    })(),
    new THREE.MeshStandardMaterial({ map: plazaT, roughness: 0.95 }),
  );
  plaza.receiveShadow = true;
  g.add(plaza);
  return g;
}

/** The middle of each part's lower stands inside the arena. */
export function courtZoneCenters(spec: CampusSpec) {
  const S = COURTSIDE.stands,
    path = new RoundedRect(S.hx, S.hz, S.r),
    d = (spec.arena.lowerRows * S.rowDepth) / 2,
    y = S.firstRow + S.rowRise * (spec.arena.lowerRows / 2) + 2;
  const at = (u: number) => {
    const p = path.at(u, d);
    return new THREE.Vector3(p.x, y, p.z);
  };
  return { east: at(2.5), north: at(4.5), west: at(6.5), south: at(0.5) } as Record<
    StandZone,
    THREE.Vector3
  >;
}

/** The arena from the inside: the court, two bowls, suites, the center-hung board and the roof. */
export function buildArenaInterior(
  spec: CampusSpec,
  b: T.Brand,
  options?: { broadcast?: boolean },
) {
  const g = new THREE.Group();
  g.name = 'arena-inside';
  // (the front wall and the rows the ball meets out of bounds: hoops.ts COURTSIDE)
  const S = COURTSIDE.stands,
    path = new RoundedRect(S.hx, S.hz, S.r);
  const A = spec.arena,
    lower = A.lowerRows,
    // each part of the arena has its own upper deck: nine rows a level
    rowsOf = (z: StandZone) => Math.max(options?.broadcast ? 9 : 0, A.zones[z].upper * 9),
    upper = Math.max(9, ...ZONE_LIST.map(rowsOf)),
    T1 = S.rowDepth,
    rise1 = (i: number) => S.firstRow + S.rowRise * i + (0.12 * i * i) / (2 * lower),
    lowerTop = rise1(lower),
    T2 = 0.8,
    upFront = lower * T1 - 2,
    concourseHeight = options?.broadcast ? 3.4 : 7.2,
    upBase = lowerTop + concourseHeight,
    rise2 = (i: number) => upBase + 0.95 + i * 0.6,
    upTop = rise2(upper),
    ceilY = upTop + 12 + (7.2 - concourseHeight),
    roofY = ceilY + 2;
  const suiteBack = upFront + 2.45;
  const deckBack = (rows: number) => (rows ? upFront + rows * T2 + 3 : suiteBack);
  const upperProfile = (rows: number): [number, number][] => {
    const base = upBase - 0.2;
    if (!rows)
      return [
        [upFront, base],
        [suiteBack, base],
        [suiteBack, roofY],
      ];

    const profile: [number, number][] = [
      [upFront, base],
      [upFront, rise2(0)],
    ];
    for (let i = 0; i < rows; i++) {
      const d = upFront + (i + 1) * T2;
      profile.push([d, rise2(i)], [d, rise2(i + 1)]);
    }
    const back = deckBack(rows);
    profile.push([back, rise2(rows)], [back, roofY]);
    return profile;
  };
  // The broadcast uses fixed tints for the stands and apron outside the playing surface.
  const deckMap = T.concreteTexture(12, 120);
  deckMap.repeat.set(1 / 6, 1 / 6);
  const deck = options?.broadcast
    ? new THREE.MeshBasicMaterial({ map: deckMap, color: '#b5b5b5' })
    : new THREE.MeshStandardMaterial({ map: deckMap, roughness: 0.9 });
  const seatM = options?.broadcast
    ? new THREE.MeshBasicMaterial({ color: '#b3b3b3' })
    : new THREE.MeshStandardMaterial({ roughness: 0.5 });
  const primary = new THREE.Color(b.primary),
    second = new THREE.Color(T.accent(b));
  // floor and court
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 70),
    options?.broadcast
      ? new THREE.MeshBasicMaterial({ color: '#25282d' })
      : new THREE.MeshStandardMaterial({ color: '#111317', roughness: 0.8 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  g.add(floor);
  const court = new THREE.Mesh(
    new THREE.PlaneGeometry(T.COURT.w + T.COURT.apron * 2, T.COURT.h + T.COURT.apron * 2),
    new THREE.MeshPhysicalMaterial({
      map: T.courtTexture(b),
      roughness: 0.6,
      clearcoat: 0.18,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.16,
    }),
  );
  court.rotation.x = -Math.PI / 2;
  court.position.y = 0.03;
  court.receiveShadow = true;
  g.add(court);
  // lower bowl
  const us = path.samples(0, 8, 30);
  {
    const prof: [number, number][] = [
      [0, 0],
      [0, rise1(0) + S.wall],
    ];
    prof.push([S.wallT, rise1(0) + S.wall], [S.wallT, rise1(0)]);
    for (let i = 0; i < lower; i++) {
      prof.push([(i + 1) * T1, rise1(i)]);
      if (i < lower - 1) prof.push([(i + 1) * T1, rise1(i + 1)]);
    }
    prof.push([lower * T1 + 4, lowerTop], [lower * T1 + 4, upBase - 0.2]);
    g.add(solid(pathStrip(path, us, prof, 6), deck));
    // the front wall carries an LED ribbon
    const rt = T.ribbonTexture(b);
    rt.repeat.set(1, 14 / 0.8);
    const ribbon = pathStrip(
      path,
      us,
      [
        [-0.02, 0.05],
        [-0.02, rise1(0) + S.wall - 0.05],
      ],
      14,
    );
    g.add(
      new THREE.Mesh(
        ribbon,
        new THREE.MeshStandardMaterial({
          map: rt,
          emissive: new THREE.Color('#ffffff'),
          emissiveMap: rt,
          emissiveIntensity: 1.4,
        }),
      ),
    );
  }
  // The concourse between the bowls is a continuous facade in the game camera.
  {
    const wallBottom = lowerTop + (options?.broadcast ? 0.6 : 1.2);
    const wallTop = upBase - 0.2;
    const wall = pathStrip(
      path,
      us,
      [
        [suiteBack, wallBottom],
        [suiteBack, wallTop],
      ],
      12,
    );
    if (options?.broadcast) {
      const windows = T.glassTexture(12, 0.08);
      windows.repeat.set(1, 6 / (wallTop - wallBottom));
      g.add(solid(wall, new THREE.MeshBasicMaterial({ map: windows, color: '#8996a7' })));
    } else {
      g.add(solid(wall, deck));
    }
    const suiteM = new THREE.MeshStandardMaterial({
        color: '#1c222b',
        roughness: 0.12,
        metalness: 0.6,
        emissive: new THREE.Color('#6b5234'),
        emissiveIntensity: 0.35,
      }),
      rt = T.ribbonTexture(b);
    rt.repeat.set(1, 22 / 2.3);
    const fasciaM = new THREE.MeshStandardMaterial({
      map: rt,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: rt,
      emissiveIntensity: 1.3,
    });
    for (const z of ZONE_LIST) {
      const [a, c] = ZONE_RANGE[z],
        zs = path.samples(a, c, 10),
        ring = A.zones[z].premium,
        rows = rowsOf(z);
      if (ring && !options?.broadcast)
        g.add(
          new THREE.Mesh(
            pathStrip(
              path,
              zs,
              [
                [upFront + 2.4, lowerTop + 6.6 - 2.7 * ring],
                [upFront + 2.4, lowerTop + 6.6],
              ],
              6,
            ),
            suiteM,
          ),
        );
      const profile = upperProfile(rows);
      const deckSection = pathStrip(path, zs, rows ? profile : profile.slice(1), 6);
      g.add(solid(deckSection, deck));
      if (!rows) continue;
      g.add(
        solid(
          pathStrip(
            path,
            zs,
            [
              [upFront + 2.4, upBase - 0.2],
              [upFront, upBase - 0.2],
            ],
            6,
          ),
          deck,
        ),
      );
      g.add(
        new THREE.Mesh(
          pathStrip(
            path,
            zs,
            [
              [upFront - 0.02, upBase - 1.4],
              [upFront - 0.02, upBase + 0.9],
            ],
            22,
          ),
          fasciaM,
        ),
      );
    }
  }
  // Close the sides where neighboring decks end at different heights and depths.
  const returns: THREE.BufferGeometry[] = [];
  for (const zone of ZONE_LIST) {
    const [boundary] = ZONE_RANGE[zone];
    const before = rowsOf(zoneAt(boundary - 0.01));
    const after = rowsOf(zone);
    if (before === after) continue;
    const taller = Math.max(before, after);
    const near = deckBack(Math.min(before, after));
    const far = deckBack(taller);
    // Below the treads this is the exposed end of the deck. Behind the shorter
    // section's back wall it continues upward to meet the roof.
    const treads = upperProfile(taller)
      .slice(1, -1)
      .filter(([d]) => d < near);
    const outline: [number, number][] = [
      [upFront, upBase - 0.2],
      [far, upBase - 0.2],
      [far, roofY],
      [near, roofY],
      [near, treads.at(-1)![1]],
      ...treads.reverse(),
    ];
    const shape = new THREE.Shape(outline.map(([d, y]) => new THREE.Vector2(d, y)));
    const geometry = new THREE.ShapeGeometry(shape);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 6, uv.getY(i) / 6);
    const { x, z, nx, nz } = path.at(boundary, 0);
    geometry.applyMatrix4(sideFrame(nx, nz, x, z));
    returns.push(geometry);
  }
  if (returns.length) {
    const sides = deck.clone();
    sides.side = THREE.DoubleSide;
    g.add(solid(merge(returns), sides));
  }
  // seats
  const seatG = merge([box(0.46, 0.08, 0.42, 0, 0.42, 0.02), box(0.46, 0.5, 0.06, 0, 0.66, -0.2)]);
  type Seat = { matrix: THREE.Matrix4; color: THREE.Color };
  type Section = { seats: Seat[]; fans: Seat[] };
  const sections = () => Array.from({ length: 8 }, (): Section => ({ seats: [], fans: [] }));
  const lowerSections = sections();
  const upperSections = sections();
  const rand = T.rng(31),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    one = new THREE.Vector3(1, 1, 1);
  const aisleU: number[] = [];
  for (let k = 0; k < 8; k++) {
    const n = k % 2 ? 1 : Math.max(1, Math.round(path.segLength(k, 0) / 9));
    for (let i = 0; i < n; i++) aisleU.push(k + (i + 0.5) / n);
  }
  const crowd = crowdOf(b, A.crowd ?? 0, T.rng(57));
  const place = (
    d: number,
    y: number,
    sections: Section[],
    keep: (u: number) => boolean,
    student: (u: number) => boolean,
    cover: (u: number) => THREE.Color | null = () => null,
  ) => {
    const L = path.length(8, d),
      aisles = aisleU.map((u) => path.length(u, d));
    for (let s = 0.3; s < L - 0.25; s += 0.5) {
      if (aisles.some((a) => Math.abs(a - s) < 0.6)) continue;
      const u = path.uAt(s, d),
        p = path.at(u, d);
      if (!keep(u)) continue;
      q.setFromAxisAngle(up, Math.atan2(-p.nx, -p.nz));
      const matrix = new THREE.Matrix4().compose(new THREE.Vector3(p.x, y, p.z), q, one),
        section = sections[Math.floor(u)],
        covered = cover(u),
        z = zoneAt(u);
      section.seats.push({
        matrix,
        color: worn(
          (covered ?? (student(u) ? second : primary)).clone().multiplyScalar(0.9 + rand() * 0.18),
          covered ? 0 : (A.zones[z].age ?? 0),
        ),
      });
      if (!covered) crowd(matrix, student(u), section.fans);
    }
  };
  const ends: Record<string, [number, number]> = {
      east: [1.6, 3.4],
      west: [5.6, 7.4],
      south: [7.6, 9.4],
      north: [3.6, 5.4],
    },
    inEnd = (u: number, z: string | null) => {
      if (!z) return false;
      const [a, c] = ends[z],
        w = ((u % 8) + 8) % 8;
      return c > 8 ? w >= a || w < c - 8 : w >= a && w < c;
    };
  const tarp = new THREE.Color('#5d6658');
  for (let i = 0; i < lower; i++)
    place(
      i * T1 + T1 * 0.5,
      rise1(i),
      lowerSections,
      () => true,
      (u) => inEnd(u, A.students) && (A.section ?? 1) >= 2 - (i < lower / 2 ? 1 : 0),
      (u) => (inEnd(u, A.building) ? tarp : null),
    );
  for (let i = 0; i < upper; i++)
    place(
      upFront + i * T2 + T2 * 0.45,
      rise2(i),
      upperSections,
      (u) => rowsOf(zoneAt(u)) > i,
      () => false,
    );
  const seating = new THREE.Group();
  seating.name = 'arena-seating';
  const stands = [...lowerSections, ...upperSections];
  // Each section has its own bounds so the camera can skip off-screen rows.
  for (const { seats } of stands) {
    if (seats.length) seating.add(instanced(seatG, seatM, seats));
  }
  g.add(seating);
  const spectators = options?.broadcast
    ? buildCrowdCards(stands.map(({ fans }) => fans))
    : instanced(
        FAN,
        new THREE.MeshStandardMaterial({ roughness: 0.8 }),
        stands.flatMap(({ fans }) => fans),
      );
  g.add(spectators);
  // the roof: dark deck, trusses and a catwalk
  const roofEdge = path.r + deckBack(upper);
  const ceil = new THREE.Mesh(
    new THREE.PlaneGeometry(
      Math.max(140, 2 * (path.hx + roofEdge)),
      Math.max(120, 2 * (path.hz + roofEdge)),
    ),
    new THREE.MeshStandardMaterial({ color: '#15171b', roughness: 0.9 }),
  );
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = roofY;
  g.add(ceil);
  const truss: { matrix: THREE.Matrix4 }[] = [];
  for (let x = -54; x <= 54; x += 9) {
    truss.push({
      matrix: beam(new THREE.Vector3(x, ceilY, -48), new THREE.Vector3(x, ceilY, 48), 0.35),
    });
    truss.push({
      matrix: beam(new THREE.Vector3(x, ceilY - 3, -48), new THREE.Vector3(x, ceilY - 3, 48), 0.3),
    });
    for (let z = -48; z < 48; z += 3)
      truss.push({
        matrix: beam(new THREE.Vector3(x, ceilY - 3, z), new THREE.Vector3(x, ceilY, z + 3), 0.12),
      });
  }
  for (let z = -45; z <= 45; z += 15)
    truss.push({
      matrix: beam(
        new THREE.Vector3(-54, ceilY - 1.5, z),
        new THREE.Vector3(54, ceilY - 1.5, z),
        0.25,
      ),
    });
  g.add(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#3a3e45', metalness: 0.6, roughness: 0.5 }),
      truss,
      false,
    ),
  );
  // banners hung from the trusses over the end
  const bannerM = new THREE.MeshStandardMaterial({
    map: T.bannerTexture(b),
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  for (let k = 0; k < 6; k++) {
    const bn = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 9.6), bannerM);
    bn.position.set(-path.hx - path.r - 6, ceilY - 9, -12.5 + k * 5);
    bn.rotation.y = Math.PI / 2;
    g.add(bn);
  }
  // the center-hung board
  if (spec.arena.videoBoard > 0) {
    const lvl = spec.arena.videoBoard,
      W = 8 + lvl * 1.6,
      H = W * 0.6,
      y = Math.min(ceilY - 9 - H / 2, 19 + H / 2),
      tex = T.boardTexture(b, 1600, 960);
    const board = new THREE.Group();
    board.position.y = y;
    board.add(
      solid(
        box(W + 0.6, H + 0.6, W * 0.62 + 0.6),
        new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.6 }),
      ),
    );
    const scr = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: tex,
      emissiveIntensity: 1.25,
    });
    const side = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: tex,
      emissiveIntensity: 1.25,
    });
    for (const [rot, off, w] of [
      [0, W * 0.31 + 0.31, W],
      [Math.PI, W * 0.31 + 0.31, W],
      [Math.PI / 2, W / 2 + 0.31, W * 0.62],
      [-Math.PI / 2, W / 2 + 0.31, W * 0.62],
    ] as const) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, H), rot % Math.PI ? side : scr);
      p.rotation.y = rot;
      p.position.set(Math.sin(rot) * off, 0, Math.cos(rot) * off);
      board.add(p);
    }
    const rt = T.ribbonTexture(b);
    for (const yy of [-H / 2 - 0.9, H / 2 + 0.9]) {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(W * 0.62, W * 0.62, 1.1, 48, 1, true),
        new THREE.MeshStandardMaterial({
          map: rt,
          emissive: new THREE.Color('#ffffff'),
          emissiveMap: rt,
          emissiveIntensity: 1.3,
        }),
      );
      band.position.y = yy;
      board.add(band);
    }
    for (const [x, z] of [
      [-W / 3, -W / 4],
      [W / 3, -W / 4],
      [-W / 3, W / 4],
      [W / 3, W / 4],
    ]) {
      const c = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, ceilY - y, 4),
        new THREE.MeshStandardMaterial({ color: '#555' }),
      );
      c.position.set(x, (ceilY - y) / 2, z);
      board.add(c);
    }
    g.add(board);
  }
  // baskets
  const padM = new THREE.MeshStandardMaterial({ color: b.primary, roughness: 0.6 });
  const steel = new THREE.MeshStandardMaterial({
    color: '#d8dbe0',
    metalness: 0.8,
    roughness: 0.3,
  });
  // Alpha-blended glass keeps the board transparent without a scene pass for refraction.
  const glassM = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.17,
    roughness: 0.18,
    depthWrite: false,
  });
  // each basket and what holds it up, where the ball meets them (hoops.ts BASKET)
  const K = BASKET,
    END = T.COURT.w / 2,
    back = HOOP_X + K.gap + K.glassT,
    armEnd = back + K.armLen;
  for (const dir of [-1, 1]) {
    const bk = new THREE.Group();
    bk.add(
      solid(
        box(
          K.baseTo - K.baseFrom,
          K.baseHigh,
          2 * K.baseHalf,
          dir * (END + (K.baseFrom + K.baseTo) / 2),
          K.baseHigh / 2,
          0,
        ),
        padM,
      ),
    );
    const boom = solid(new THREE.BoxGeometry(1, 1, 1), padM);
    boom.applyMatrix4(
      beam(
        new THREE.Vector3(dir * (END + K.boomFoot[0]), K.boomFoot[1], 0),
        new THREE.Vector3(dir * armEnd, K.armY, 0),
        2 * K.boomR,
      ),
    );
    bk.add(boom);
    bk.add(
      solid(
        box(K.armLen, 2 * K.armHalf, 2 * K.armHalf, dir * (back + K.armLen / 2), K.armY, 0),
        steel,
      ),
    );
    const bb = new THREE.Mesh(
      new THREE.BoxGeometry(K.glassT, K.glassHigh - K.glassLow, 2 * K.glassHalf),
      glassM,
    );
    bb.position.set(dir * (HOOP_X + K.gap + K.glassT / 2), (K.glassLow + K.glassHigh) / 2, 0);
    bk.add(bb);
    // the shooter's square on the face of the glass, its bottom at the ring
    const frameLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.45, 0.6),
      new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true }),
    );
    frameLine.position.set(dir * (HOOP_X + K.gap - 0.02), RIM_HEIGHT + 0.225, 0);
    bk.add(frameLine);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(K.rim, K.tube, 8, 32),
      new THREE.MeshStandardMaterial({ color: '#ff5a1f', roughness: 0.4 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(dir * HOOP_X, RIM_HEIGHT, 0);
    bk.add(rim);
    const net = new THREE.Mesh(
      new THREE.CylinderGeometry(K.rim, 0.15, 0.42, 12, 3, true),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        wireframe: true,
        transparent: true,
        opacity: 0.8,
      }),
    );
    net.position.set(dir * HOOP_X, RIM_HEIGHT - 0.22, 0);
    bk.add(net);
    g.add(bk);
  }
  // the scorer's table and team benches
  const st = T.ribbonTexture(b);
  st.repeat.set(2, 1);
  const C = COURTSIDE,
    SIDE = T.COURT.h / 2,
    across = (x0: number, x1: number, out0: number, out1: number, high: number) =>
      box(x1 - x0, high, out1 - out0, (x0 + x1) / 2, high / 2, -(SIDE + (out0 + out1) / 2));
  const table = new THREE.Mesh(
    across(C.table.x0, C.table.x1, C.table.out0, C.table.out1, C.table.high),
    new THREE.MeshStandardMaterial({
      map: st,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: st,
      emissiveIntensity: 1.1,
    }),
  );
  g.add(table);
  for (const n of C.benches) g.add(solid(across(n.x0, n.x1, n.out0, n.out1, n.high), padM));
  if (options?.broadcast) {
    // Draw the backdrop after the opaque objects that can cover it.
    for (const part of g.children)
      if (part instanceof THREE.Mesh && part.material === deck) part.renderOrder = 1;
    floor.renderOrder = 2;
    ceil.renderOrder = 2;
  }
  return { group: g, court, seating, spectators, ceilY, upTop };
}
