// The football stadium, built from the campus spec: a lower bowl all the way around, decks on the
// sides and ends, suites, the press box, the video board, light masts and the brick shell.
import * as THREE from 'three';
import type { CampusSpec, StandZone } from './spec';
import * as T from './textures';
import {
  RoundedRect,
  pathStrip,
  straightProfile,
  sideFrame,
  box,
  merge,
  solid,
  instanced,
  beam,
} from './geo';
import { ZONE_RANGE, zoneAt, inZone, worn, crowdOf, FAN } from './crowd';
import { buildCrowdCards } from './crowd-cards';

/** The bowl's inner edge: the field, its apron and the track of space before the front wall. */
export const BOWL = new RoundedRect(52, 24, 14);
const TREAD = 0.85;
const FRONT = 1.5;

export const rowHeight = (i: number, rows: number) => FRONT + 0.3 * i + (0.25 * i * i) / (2 * rows);

const ZONE_U = ZONE_RANGE,
  zoneOf = zoneAt;

/** Where each deck stands: its outward direction and the inner boundary point it measures from. */
const SIDES: Record<StandZone, { nx: number; nz: number; ox: number; oz: number; len: number }> = {
  south: { nx: 0, nz: -1, ox: 0, oz: -(BOWL.hz + BOWL.r), len: 124 },
  north: { nx: 0, nz: 1, ox: 0, oz: BOWL.hz + BOWL.r, len: 124 },
  east: { nx: 1, nz: 0, ox: BOWL.hx + BOWL.r, oz: 0, len: 84 },
  west: { nx: -1, nz: 0, ox: -(BOWL.hx + BOWL.r), oz: 0, len: 84 },
};

/** The middle of each part's stands, where the picture marks the part a player can tap. */
export function zoneCenters(spec: CampusSpec) {
  const rows = spec.stadium!.lowerRows,
    d = (rows * TREAD) / 2;
  return Object.fromEntries(
    (Object.keys(SIDES) as StandZone[]).map((z) => {
      const s = SIDES[z];
      return [
        z,
        new THREE.Vector3(s.ox + s.nx * d, rowHeight(rows / 2, rows) + 4, s.oz + s.nz * d),
      ];
    }),
  ) as Record<StandZone, THREE.Vector3>;
}

type Mats = ReturnType<typeof materials>;
function materials(b: T.Brand) {
  const concreteMap = T.concreteTexture(3, 186);
  concreteMap.repeat.set(1, 1);
  const deckMap = T.concreteTexture(4, 158);
  deckMap.repeat.set(1 / 8, 1 / 8);
  const brick = T.brickTexture('#7a3a29');
  return {
    concrete: new THREE.MeshStandardMaterial({ map: concreteMap, roughness: 0.92 }),
    deck: new THREE.MeshStandardMaterial({ map: deckMap, roughness: 0.9 }),
    brick: new THREE.MeshStandardMaterial({ map: brick, roughness: 0.88 }),
    glass: T.glassMaterial(2, 0.06),
    steel: new THREE.MeshStandardMaterial({ color: '#9aa1a9', roughness: 0.45, metalness: 0.7 }),
    girder: new THREE.MeshStandardMaterial({ color: '#5d636b', roughness: 0.55, metalness: 0.6 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: '#2b2f35', roughness: 0.6, metalness: 0.5 }),
    seat: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
    pad: new THREE.MeshStandardMaterial({ color: b.primary, roughness: 0.7 }),
    accent: new THREE.MeshStandardMaterial({ color: T.accent(b), roughness: 0.5 }),
    goal: new THREE.MeshStandardMaterial({ color: '#f4d21c', roughness: 0.35, metalness: 0.2 }),
    hole: new THREE.MeshStandardMaterial({ color: '#0d0f12', roughness: 1 }),
    paving: (() => {
      const t = T.concreteTexture(21, 150);
      t.repeat.set(1 / 2, 1 / 2);
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
    })(),
    turfEdge: new THREE.MeshStandardMaterial({ color: '#2c6129', roughness: 0.95 }),
    light: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: new THREE.Color('#fff6e0'),
      emissiveIntensity: 1.6,
    }),
    tarp: new THREE.MeshStandardMaterial({
      map: (() => {
        const t = T.tarpTexture();
        t.repeat.set(1.2, 1);
        return t;
      })(),
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
    primer: new THREE.MeshStandardMaterial({ color: '#8f3d26', roughness: 0.65, metalness: 0.35 }),
    craneYellow: new THREE.MeshStandardMaterial({
      color: '#f2b705',
      roughness: 0.45,
      metalness: 0.3,
    }),
    dirt: new THREE.MeshStandardMaterial({ color: '#8a7559', roughness: 1 }),
  };
}

/** One seat: pan and back, about half a meter wide, facing local +z. */
function seatGeometry() {
  const back = box(0.46, 0.5, 0.06, 0, 0.62, -0.2);
  back.rotateX(-0.12);
  return merge([
    box(0.46, 0.08, 0.42, 0, 0.42, 0.02),
    back,
    box(0.06, 0.38, 0.3, 0.23, 0.2, -0.02),
  ]);
}

/** The seat letters: the school's short name laid out in seats on the north sideline. */
function letterMask(text: string, cols: number, rows: number) {
  const c = document.createElement('canvas');
  c.width = cols;
  c.height = rows;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cols, rows);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = rows * 0.82;
  ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
  const w = ctx.measureText(text).width;
  if (w > cols * 0.9) size *= (cols * 0.9) / w;
  ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
  ctx.fillText(text, cols / 2, rows / 2 + size * 0.04);
  const d = ctx.getImageData(0, 0, cols, rows).data;
  return (x: number, y: number) => {
    const xi = Math.floor(x * cols),
      yi = Math.floor((1 - y) * rows);
    if (xi < 0 || yi < 0 || xi >= cols || yi >= rows) return false;
    return d[(yi * cols + xi) * 4] > 127;
  };
}

export function buildStadium(spec: CampusSpec, b: T.Brand, options?: { crowdCards?: boolean }) {
  const g = new THREE.Group();
  g.name = 'stadium';
  const S = spec.stadium!,
    M = materials(b),
    rows = S.lowerRows,
    top = rowHeight(rows, rows),
    outer = rows * TREAD,
    shell = outer + 6.5;
  const seatG = seatGeometry();
  type Seat = { matrix: THREE.Matrix4; color: THREE.Color };
  type Section = { seats: Seat[]; fans: Seat[] };
  const makeSections = (count: number) =>
    Array.from({ length: count }, (): Section => ({ seats: [], fans: [] }));
  const sections = makeSections(32);
  const lowerSectionCount = sections.length;
  const primary = new THREE.Color(b.primary),
    second = new THREE.Color(T.accent(b)),
    rand = T.rng(17);
  const crowd = crowdOf(b, S.crowd ?? 0, T.rng(41));
  const seatColor = (base: THREE.Color) => {
    const k = 0.9 + rand() * 0.18;
    return base.clone().multiplyScalar(k);
  };

  // ---- the field ------------------------------------------------------------------------------
  {
    const shape = new THREE.Shape(),
      n = 120;
    for (let i = 0; i <= n; i++) {
      const p = BOWL.at((i / n) * 8, 0);
      if (i === 0) shape.moveTo(p.x, -p.z);
      else shape.lineTo(p.x, -p.z);
    }
    const geo = new THREE.ShapeGeometry(shape, 24);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position'),
      uv = geo.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(
        i,
        (pos.getX(i) + T.TURF.w / 2) / T.TURF.w,
        1 - (pos.getZ(i) + T.TURF.h / 2) / T.TURF.h,
      );
    }
    const tex = T.fieldTexture(b);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const field = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 }),
    );
    field.receiveShadow = true;
    field.position.y = 0.02;
    g.add(field);
  }

  // ---- lower bowl -------------------------------------------------------------------------------
  const us = BOWL.samples(0, 8, 30);
  {
    const prof: [number, number][] = [
      [0, 0],
      [0, FRONT],
    ];
    for (let i = 0; i < rows; i++) {
      const y = rowHeight(i, rows),
        y2 = rowHeight(i + 1, rows);
      prof.push([(i + 1) * TREAD, y]);
      if (i < rows - 1) prof.push([(i + 1) * TREAD, y2]);
    }
    // the concourse on top, its parapet and the back of the shell
    prof.push([outer, top], [shell - 0.4, top], [shell - 0.4, top + 1.1], [shell, top + 1.1]);
    g.add(solid(pathStrip(BOWL, us, prof, 6), M.deck));
    // padded front wall
    g.add(
      solid(
        pathStrip(
          BOWL,
          us,
          [
            [-0.08, 0],
            [-0.08, FRONT + 0.05],
            [0, FRONT + 0.05],
          ],
          4,
        ),
        M.pad,
      ),
    );
    // the brick shell, outside face
    const brickG = pathStrip(
      BOWL,
      us,
      [
        [shell, top + 1.1],
        [shell, 0],
      ],
      4,
    );
    g.add(solid(brickG, M.brick));
  }

  // seats, aisles and tunnels
  const closedZones = (Object.keys(S.zones) as StandZone[]).filter((z) => S.zones[z].closed);
  const aisles: number[] = [];
  for (let k = 0; k < 8; k++) {
    const n = k % 2 ? 2 : Math.max(2, Math.round(BOWL.segLength(k, 0) / 15));
    for (let i = 0; i < n; i++) aisles.push(k + (i + 0.5) / n);
  }
  const tunnels = aisles.filter((_, i) => i % 2 === 0);
  const tunnelRows = [Math.round(rows * 0.3), Math.round(rows * 0.3) + 6];
  const letters = letterMask(b.abbr, 220, rows);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    one = new THREE.Vector3(1, 1, 1),
    up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < rows; i++) {
    const d = i * TREAD + TREAD * 0.5,
      y = rowHeight(i, rows),
      L = BOWL.length(8, d),
      aisleS = aisles.map((u) => BOWL.length(u, d)),
      tunnelS = tunnels.map((u) => BOWL.length(u, d)),
      inTunnel = i >= tunnelRows[0] && i < tunnelRows[1];
    for (let s = 0.3; s < L - 0.25; s += 0.5) {
      if (aisleS.some((a) => Math.abs(a - s) < 0.7)) continue;
      if (inTunnel && tunnelS.some((a) => Math.abs(a - s) < 2.2)) continue;
      const u = BOWL.uAt(s, d),
        p = BOWL.at(u, d);
      q.setFromAxisAngle(up, Math.atan2(-p.nx, -p.nz));
      m.compose(new THREE.Vector3(p.x, y, p.z), q, one);
      let color = primary;
      if (u >= 4 && u < 5) {
        if (letters(u - 4, (i + 0.5) / rows)) color = second;
      }
      // the student section wears the second color: the front rows of its end, or the whole end
      // once it is built bigger
      const z = zoneOf(u),
        student =
          !!S.students && inZone(u, S.students) && (i < rows * 0.55 || (S.section ?? 1) >= 2);
      if (student) color = second;
      const matrix = m.clone();
      const section = sections[Math.floor(u * 2) + (i < rows / 2 ? 0 : 16)];
      section.seats.push({ matrix, color: worn(seatColor(color), S.zones[z].age ?? 0) });
      if (!S.zones[z].closed) crowd(matrix, student, section.fans);
    }
  }
  // tunnel mouths: a dark opening on the rake with concrete cheeks
  for (const u of tunnels) {
    const [r0, r1] = tunnelRows,
      d0 = r0 * TREAD,
      d1 = r1 * TREAD,
      y0 = rowHeight(r0, rows),
      y1 = rowHeight(r1, rows),
      p0 = BOWL.at(u, d0),
      p1 = BOWL.at(u, d1),
      t = new THREE.Vector3(-p0.nz, 0, p0.nx);
    const a = new THREE.Vector3(p0.x, y0 + 0.02, p0.z),
      c = new THREE.Vector3(p1.x, y1 + 0.02, p1.z);
    const hole = new THREE.BufferGeometry().setFromPoints([
      a.clone().addScaledVector(t, -1.7),
      a.clone().addScaledVector(t, 1.7),
      c.clone().addScaledVector(t, -1.7),
      c.clone().addScaledVector(t, 1.7),
    ]);
    hole.setIndex([0, 2, 1, 1, 2, 3]);
    hole.computeVertexNormals();
    const hm = new THREE.Mesh(hole, M.hole);
    hm.material.side = THREE.DoubleSide;
    g.add(hm);
    const cheek = new THREE.BoxGeometry(0.3, 0.9, 1);
    for (const side of [-1.9, 1.9]) {
      const from = a
          .clone()
          .addScaledVector(t, side)
          .add(new THREE.Vector3(0, 0.55, 0)),
        to = c
          .clone()
          .addScaledVector(t, side)
          .add(new THREE.Vector3(0, 0.55, 0)),
        len = from.distanceTo(to),
        mesh = solid(cheek, M.deck);
      mesh.position.copy(from).add(to).multiplyScalar(0.5);
      mesh.scale.set(1, 1, len);
      mesh.lookAt(to);
      g.add(mesh);
    }
    // a rail across the top of the opening
    const rail = solid(new THREE.BoxGeometry(3.8, 0.9, 0.25), M.deck);
    rail.position.set(p1.x, y1 + 0.5, p1.z);
    rail.rotation.y = Math.atan2(-p1.nx, -p1.nz);
    g.add(rail);
  }

  // ---- decks --------------------------------------------------------------------------------
  const deckFront = outer - 4.5,
    deckBase = top + 2.6,
    suiteTop = deckBase + (options?.crowdCards ? 3.8 : 7.2),
    tread2 = 0.8,
    rise2 = 0.58;
  const deckProfile = (deckRows: number, back: number) => {
    const p: [number, number][] = [
      [deckFront, suiteTop - 0.6],
      [deckFront, suiteTop + 0.9],
    ];
    for (let i = 0; i < deckRows; i++) {
      const y = suiteTop + 0.9 + i * rise2;
      p.push([deckFront + (i + 1) * tread2, y]);
      p.push([deckFront + (i + 1) * tread2, y + rise2]);
    }
    const end = deckFront + deckRows * tread2,
      yTop = suiteTop + 0.9 + deckRows * rise2;
    p.push([end + 0.4, yTop], [end + 0.4, yTop + 1.1], [back, yTop + 1.1], [back, 0], [shell, 0]);
    p.push([shell, deckBase], [deckFront + 2.5, deckBase], [deckFront + 2.5, suiteTop - 0.6]);
    return { p, yTop, end };
  };

  if (options?.crowdCards) {
    // Live cameras see the entire bowl. Follow the same curve as the lower deck so seats,
    // spectators and ribbon span the corners as well as the four straight stands.
    const deckRows = Object.values(S.zones).some((zone) => zone.upper >= 2) ? 17 : 12;
    const back = deckFront + deckRows * tread2 + 3.5;
    const { p } = deckProfile(deckRows, back);
    g.add(solid(pathStrip(BOWL, us, p, 6), M.deck));
    const wallBottom = top + 0.9;
    const wallTop = suiteTop - 0.6;
    const windows = T.glassTexture(4, 0.045);
    windows.repeat.set(1, 6 / (wallTop - wallBottom));
    g.add(
      solid(
        pathStrip(
          BOWL,
          us,
          [
            [deckFront + 2.4, wallBottom],
            [deckFront + 2.4, wallTop],
          ],
          12,
        ),
        new THREE.MeshBasicMaterial({ map: windows, color: '#8996a7' }),
      ),
    );

    const ribbonHeight = 1.25;
    const texture = T.ribbonTexture(b);
    texture.repeat.set(1, 30 / ribbonHeight);
    g.add(
      new THREE.Mesh(
        pathStrip(
          BOWL,
          us,
          [
            [deckFront - 0.03, suiteTop + 0.8 - ribbonHeight],
            [deckFront - 0.03, suiteTop + 0.8],
          ],
          30,
        ),
        new THREE.MeshBasicMaterial({ map: texture }),
      ),
    );

    const deckSections = makeSections(16);
    sections.push(...deckSections);
    for (let i = 0; i < deckRows; i++) {
      const d = deckFront + (i + 0.45) * tread2;
      const y = suiteTop + 0.9 + i * rise2;
      const length = BOWL.length(8, d);
      const aisleDistances = aisles.map((u) => BOWL.length(u, d));
      for (let s = 0.3; s < length - 0.25; s += 0.5) {
        if (aisleDistances.some((a) => Math.abs(a - s) < 0.7)) continue;
        const u = BOWL.uAt(s, d);
        const point = BOWL.at(u, d);
        const zone = S.zones[zoneOf(u)];
        q.setFromAxisAngle(up, Math.atan2(-point.nx, -point.nz));
        const matrix = new THREE.Matrix4().compose(new THREE.Vector3(point.x, y, point.z), q, one);
        const section = deckSections[Math.floor(u * 2)];
        section.seats.push({ matrix, color: worn(seatColor(primary), zone.age ?? 0) });
        if (!zone.closed) crowd(matrix, false, section.fans);
      }
    }
  }

  // The campus facilities view keeps its individual expansion structures.
  const detachedDecks = options?.crowdCards ? [] : (Object.keys(SIDES) as StandZone[]);
  for (const zone of detachedDecks) {
    const st = S.zones[zone],
      side = SIDES[zone],
      frame = sideFrame(side.nx, side.nz, side.ox, side.oz);
    const isSide = zone === 'south' || zone === 'north',
      maxRows = isSide ? 27 : 22,
      press = zone === 'south' && S.pressBox,
      deckRows = Math.min(press ? 17 : maxRows, st.upper >= 2 ? maxRows : isSide ? 17 : 13),
      back = deckFront + maxRows * tread2 + 3.5,
      { p, yTop, end } = deckProfile(deckRows, back);
    if (st.work)
      g.add(buildWorkSite(frame, side.len, st.upper ? back : shell, st.upper ? yTop : top, M));
    if (st.building) {
      g.add(buildConstruction(frame, side.len, p, yTop, end, back, M, deckRows, tread2, rise2));
      continue;
    }
    if (!st.upper && st.premium) {
      g.add(buildSuiteBox(frame, side.len, outer, top, shell, st.premium, M, b));
      continue;
    }
    if (!st.upper) continue;
    const deck = solid(straightProfile(p, side.len), M.deck);
    deck.applyMatrix4(frame);
    g.add(deck);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadows = true) => {
      geo.applyMatrix4(frame);
      const mesh = shadows ? solid(geo, mat) : new THREE.Mesh(geo, mat);
      g.add(mesh);
      return mesh;
    };
    // suites or club seats: up to two glass levels under the deck, concrete where there are
    // none, and a ribbon board along their sill
    {
      const levelH = (suiteTop - deckBase - 1.4) / 2,
        glassH = levelH * st.premium,
        wallH = suiteTop - deckBase - 1.4 - glassH;
      if (wallH > 0.1) {
        const wall = box(0.4, wallH, side.len - 2, deckFront + 2.6, deckBase + 0.7 + wallH / 2, 0);
        add(wall, M.concrete);
      }
      if (st.premium) {
        const gl = new THREE.PlaneGeometry(side.len - 2, glassH);
        gl.rotateY(-Math.PI / 2);
        const uv = gl.getAttribute('uv');
        for (let i = 0; i < uv.count; i++)
          uv.setXY(i, uv.getX(i) * (side.len / 8), uv.getY(i) * 1.5);
        gl.translate(deckFront + 2.45, suiteTop - 0.7 - glassH / 2, 0);
        add(gl, M.glass, false);
      }
      const ribbon = new THREE.PlaneGeometry(side.len - 2, 1.1);
      ribbon.rotateY(-Math.PI / 2);
      const ruv = ribbon.getAttribute('uv');
      for (let i = 0; i < ruv.count; i++) ruv.setX(i, ruv.getX(i) * (side.len / 30));
      ribbon.translate(deckFront + 2.42, deckBase + 0.6, 0);
      const rt = T.ribbonTexture(b);
      add(
        ribbon,
        new THREE.MeshStandardMaterial({
          map: rt,
          emissive: new THREE.Color('#ffffff'),
          emissiveMap: rt,
          emissiveIntensity: 0.9,
        }),
        false,
      );
    }
    // outside glass face and a sign with the school's name
    {
      const h = yTop + 1.1,
        face = new THREE.PlaneGeometry(side.len - 1, h - 6);
      face.rotateY(Math.PI / 2);
      const uv = face.getAttribute('uv');
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, uv.getX(i) * (side.len / 8), uv.getY(i) * ((h - 6) / 8));
      face.translate(back + 0.05, 6 + (h - 6) / 2, 0);
      add(face, M.glass, false);
      const signW = Math.min(60, side.len * 0.5),
        sign = new THREE.PlaneGeometry(signW, signW * 0.156);
      sign.rotateY(Math.PI / 2);
      sign.translate(back + 0.4, h - signW * 0.1, 0);
      const st2 = T.signTexture(b, b.name);
      add(sign, new THREE.MeshStandardMaterial({ map: st2, roughness: 0.6 }), false);
      // vertical fins over the glass
      const fins: { matrix: THREE.Matrix4 }[] = [];
      for (let z = -side.len / 2 + 2; z <= side.len / 2 - 2; z += 4)
        fins.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(back + 0.6, 6 + (h - 6) / 2 - 3, z).applyMatrix4(frame),
            new THREE.Quaternion().setFromRotationMatrix(frame),
            new THREE.Vector3(1.2, h - 12, 0.35),
          ),
        });
      g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.steel, fins));
      // base podium in brick
      add(box(back - shell + 0.6, 6, side.len, (back + shell) / 2, 3, 0), M.brick);
    }
    // seats on the deck
    const deckSections = makeSections(4);
    sections.push(...deckSections);
    for (let i = 0; i < deckRows; i++) {
      const d = deckFront + i * tread2 + tread2 * 0.45,
        y = suiteTop + 0.9 + i * rise2;
      for (let s = -side.len / 2 + 1; s < side.len / 2 - 0.8; s += 0.5) {
        const k = (s + side.len / 2) % 14;
        if (k < 1.3) continue;
        const local = new THREE.Vector3(d, y, s).applyMatrix4(frame);
        q.setFromAxisAngle(up, Math.atan2(-side.nx, -side.nz));
        const matrix = new THREE.Matrix4().compose(local, q, one);
        const section =
          deckSections[Math.floor(((s + side.len / 2) / side.len) * deckSections.length)];
        section.seats.push({ matrix, color: worn(seatColor(primary), st.age ?? 0) });
        crowd(matrix, false, section.fans);
      }
    }
    // the press box on top of the south deck
    if (press) {
      const pd0 = end + 0.6,
        y0 = yTop + 1.1,
        h = 10;
      add(box(back - pd0, h, side.len * 0.72, (pd0 + back) / 2, y0 + h / 2, 0), M.concrete);
      const gl = new THREE.PlaneGeometry(side.len * 0.7, h - 2.4);
      gl.rotateY(-Math.PI / 2);
      const uv = gl.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (side.len / 7), uv.getY(i) * 1.6);
      gl.translate(pd0 - 0.05, y0 + h / 2, 0);
      add(gl, M.glass, false);
      // the slab between its two floors
      add(box(1.2, 0.5, side.len * 0.72, pd0 - 0.5, y0 + h / 2, 0), M.concrete);
    }
    // the canopy roof with its light bank
    {
      const y0 = (press ? yTop + 1.1 + 10 : yTop + 1.1) + 4,
        c0 = deckFront + 4,
        c1 = back + 1.5,
        roof = box(c1 - c0, 1.0, side.len + 2, (c0 + c1) / 2, y0, 0);
      add(roof, M.steel);
      add(box(0.6, 2.4, side.len + 2, c0, y0 - 0.7, 0), M.pad);
      // columns at the back
      for (let z = -side.len / 2 + 4; z <= side.len / 2 - 4; z += 20)
        add(box(0.8, y0 - (yTop + 1.1), 0.8, back - 1, (y0 + yTop + 1.1) / 2, z), M.steel);
      // lights hung under the leading edge
      const lights: { matrix: THREE.Matrix4 }[] = [];
      for (let z = -side.len / 2 + 3; z <= side.len / 2 - 3; z += 1.6)
        lights.push({
          matrix: new THREE.Matrix4().compose(
            new THREE.Vector3(c0 + 1.2, y0 - 1.0, z).applyMatrix4(frame),
            new THREE.Quaternion().setFromRotationMatrix(frame),
            new THREE.Vector3(0.9, 0.6, 1.1),
          ),
        });
      g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.light, lights, false));
    }
  }

  // closed seats under construction: covered with tarps
  for (const z of closedZones) {
    const [a, c] = ZONE_U[z],
      prof: [number, number][] = [];
    for (let i = 0; i < rows; i++)
      prof.push(
        [i * TREAD + 0.1, rowHeight(i, rows) + 0.95],
        [i * TREAD + TREAD * 0.7, rowHeight(i, rows) + 0.75],
      );
    const tarp = pathStrip(BOWL, BOWL.samples(a + 0.05, c - 0.05, 16), prof, 6);
    const mesh = new THREE.Mesh(tarp, M.tarp);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    g.add(mesh);
  }

  const seating = new THREE.Group();
  seating.name = 'stadium-seating';
  // Distant live upper rows use a seat back and pan, with four triangles per seat.
  const upperSeat = options?.crowdCards
    ? {
        geometry: merge([
          new THREE.PlaneGeometry(0.46, 0.5).translate(0, 0.62, -0.2),
          new THREE.PlaneGeometry(0.46, 0.42).rotateX(-Math.PI / 2).translate(0, 0.42, 0.02),
        ]),
        material: M.seat.clone(),
      }
    : null;
  if (upperSeat) upperSeat.material.side = THREE.DoubleSide;
  sections.forEach(({ seats }, index) => {
    if (!seats.length) return;
    const upper = index >= lowerSectionCount ? upperSeat : null;
    seating.add(instanced(upper?.geometry ?? seatG, upper?.material ?? M.seat, seats));
  });
  const spectators = options?.crowdCards
    ? buildCrowdCards(sections.map(({ fans }) => fans))
    : instanced(
        FAN,
        new THREE.MeshStandardMaterial({ roughness: 0.8 }),
        sections.flatMap(({ fans }) => fans),
        false,
      );
  g.add(seating, spectators);

  // ---- the shell outside: pilasters, banners and gates -----------------------------------------
  {
    const pil: { matrix: THREE.Matrix4 }[] = [],
      banners: THREE.BufferGeometry[] = [],
      L = BOWL.length(8, shell);
    const bannerMat = new THREE.MeshStandardMaterial({
      map: T.bannerTexture(b),
      roughness: 0.8,
      side: THREE.DoubleSide,
    });
    let n = 0;
    for (let s = 0; s < L; s += 9) {
      const u = BOWL.uAt(s, shell),
        p = BOWL.at(u, shell),
        z = zoneOf(u);
      // sides with a deck have their own face
      const zs = S.zones[z],
        faced = zs.upper > 0 || zs.building;
      if ((z === 'south' || z === 'north') && faced && Math.abs(p.x) < 60) continue;
      if ((z === 'east' || z === 'west') && faced && Math.abs(p.z) < 40) continue;
      const rot = Math.atan2(p.nx, p.nz);
      pil.push({
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(p.x + p.nx * 0.45, (top + 1.6) / 2, p.z + p.nz * 0.45),
          new THREE.Quaternion().setFromAxisAngle(up, rot),
          new THREE.Vector3(1.3, top + 1.6, 0.9),
        ),
      });
      if (n++ % 2 === 0) {
        const s2 = s + 4.5,
          u2 = BOWL.uAt(s2, shell),
          p2 = BOWL.at(u2, shell),
          bg = new THREE.PlaneGeometry(3.2, 9.6);
        bg.rotateY(Math.atan2(p2.nx, p2.nz));
        bg.translate(p2.x + p2.nx * 0.25, top - 7.5, p2.z + p2.nz * 0.25);
        banners.push(bg);
      }
    }
    g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.brick, pil));
    g.add(solid(merge(banners), bannerMat));
    // a stone band along the top of the shell
    g.add(
      solid(
        pathStrip(BOWL, us, [
          [shell - 0.5, top + 1.5],
          [shell + 0.2, top + 1.5],
          [shell + 0.2, top - 0.2],
        ]),
        M.concrete,
      ),
    );
    // gates on the west end and the corners
    const conc = S.concourse;
    for (const u of [
      6.5,
      7.5,
      1.5,
      ...(conc >= 2 ? [3.5, 5.5] : []),
      ...(conc >= 3 ? [2.5] : []),
    ]) {
      const p = BOWL.at(u, shell),
        rot = Math.atan2(p.nx, p.nz),
        gate = new THREE.Group();
      gate.position.set(p.x, 0, p.z);
      gate.rotation.y = rot;
      const frameM = solid(box(22, 13, 5, 0, 6.5, 2.5), M.concrete);
      gate.add(frameM);
      const glassG = new THREE.PlaneGeometry(18, 8.5);
      const guv = glassG.getAttribute('uv');
      for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) * 2.2, guv.getY(i) * 1.1);
      const gm = new THREE.Mesh(glassG, M.glass);
      gm.position.set(0, 4.6, 5.02);
      gate.add(gm);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(18, 2.8),
        new THREE.MeshStandardMaterial({
          map: T.signTexture(b, b.name, 2048, 320),
          roughness: 0.6,
        }),
      );
      sign.position.set(0, 10.9, 5.03);
      gate.add(sign);
      g.add(gate);
    }
  }

  // ---- plaza -----------------------------------------------------------------------------------
  {
    const plaza = pathStrip(
      BOWL,
      us,
      [
        [shell, 0.03],
        [shell + 22 + S.concourse * 8, 0.03],
      ],
      6,
    );
    const mesh = new THREE.Mesh(plaza, M.paving);
    mesh.receiveShadow = true;
    g.add(mesh);
  }

  // ---- the recruit lounge: a glass pavilion on the plaza by the south-west gate ----------------
  if (S.lounge > 0) {
    const lvl = S.lounge,
      p = BOWL.at(7.05, shell + 14),
      lounge = new THREE.Group();
    lounge.position.set(p.x, 0, p.z);
    lounge.rotation.y = Math.atan2(p.nx, p.nz);
    const W = 16 + lvl * 8,
      D = 10 + lvl * 2,
      H = 4.5 * lvl + 1;
    lounge.add(solid(box(W + 1, 0.6, D + 1, 0, H + 0.3, 0), M.concrete));
    const glass = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), M.glass);
    glass.position.y = H / 2;
    lounge.add(glass);
    for (const x of [-W / 2, W / 2]) lounge.add(solid(box(0.6, H, D, x, H / 2, 0), M.steel));
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 0.7, W * 0.11),
      new THREE.MeshStandardMaterial({ map: T.signTexture(b, b.nickname), roughness: 0.6 }),
    );
    sign.position.set(0, H + 1.4, D / 2 + 0.55);
    lounge.add(sign);
    g.add(lounge);
  }

  // ---- video board on the west end -------------------------------------------------------------
  if (S.videoBoard > 0) {
    const lvl = S.videoBoard,
      W = 26 + lvl * 9,
      H = W * 0.36,
      x = -(BOWL.hx + BOWL.r + outer + 2),
      y0 = top + 6;
    const vb = new THREE.Group();
    vb.position.set(x, 0, 0);
    vb.add(solid(box(3, H + 2, W + 2, -1.2, y0 + H / 2, 0), M.darkSteel));
    const tex = T.boardTexture(b);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H),
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex,
        emissiveIntensity: 1.1,
        roughness: 0.4,
      }),
    );
    screen.rotation.y = Math.PI / 2;
    screen.position.set(0.32, y0 + H / 2, 0);
    vb.add(screen);
    // its legs and a logo plate on the back
    for (const z of [-W * 0.3, W * 0.3])
      vb.add(solid(box(2.2, y0, 2.2, -1.2, y0 / 2, z), M.darkSteel));
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(H * 0.8, H * 0.8),
      new THREE.MeshStandardMaterial({ map: T.logoTexture(b), transparent: true, roughness: 0.6 }),
    );
    back.rotation.y = -Math.PI / 2;
    back.position.set(-2.75, y0 + H / 2, 0);
    vb.add(back);
    g.add(vb);
  }

  // ---- light masts at the four corners ----------------------------------------------------------
  for (const u of [1.5, 3.5, 5.5, 7.5]) {
    const p = BOWL.at(u, shell + 3),
      h = 70,
      base = new THREE.Vector3(p.x, 0, p.z),
      tip = new THREE.Vector3(p.x - p.nx * 6, h, p.z - p.nz * 6);
    const mast = solid(new THREE.CylinderGeometry(0.6, 1.1, 1, 12), M.steel);
    mast.applyMatrix4(beam(base, tip, 1));
    g.add(mast);
    const head = new THREE.Group();
    head.position.copy(tip).add(new THREE.Vector3(0, 3, 0));
    head.lookAt(0, 0, 0);
    head.add(solid(box(14, 9, 0.8, 0, 0, -0.4), M.darkSteel));
    const lamps: { matrix: THREE.Matrix4 }[] = [];
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 8; c++)
        lamps.push({
          matrix: new THREE.Matrix4().makeTranslation(-5.6 + c * 1.6, -3 + r * 2, 0.25),
        });
    head.add(instanced(new THREE.BoxGeometry(1.2, 1.4, 0.5), M.light, lamps, false));
    g.add(head);
  }

  // ---- goal posts and benches --------------------------------------------------------------------
  for (const dir of [-1, 1]) {
    const x = dir * (T.FIELD.w / 2 + 0.05),
      gp = new THREE.Group();
    gp.position.set(x, 0, 0);
    const pole = (a: THREE.Vector3, c: THREE.Vector3, r: number) => {
      const mesh = solid(new THREE.CylinderGeometry(r, r, 1, 10), M.goal);
      mesh.applyMatrix4(beam(a, c, 1));
      gp.add(mesh);
    };
    const back = dir * 1.8;
    pole(new THREE.Vector3(back, 0, 0), new THREE.Vector3(back, 3.4, 0), 0.17);
    pole(new THREE.Vector3(back, 3.4, 0), new THREE.Vector3(0, 3.05, 0), 0.12);
    pole(new THREE.Vector3(0, 3.05, -2.82), new THREE.Vector3(0, 3.05, 2.82), 0.08);
    for (const z of [-2.82, 2.82])
      pole(new THREE.Vector3(0, 3.05, z), new THREE.Vector3(0, 13.7, z), 0.06);
    gp.add(solid(box(0.6, 2, 0.6, back, 1, 0), M.pad));
    g.add(gp);
  }
  for (const side of [-1, 1]) {
    const benches = solid(box(36, 0.9, 1.2, 0, 0.45, side * (T.FIELD.h / 2 + 7)), M.pad);
    g.add(benches);
    const shade = solid(box(36, 0.12, 2.4, 0, 2.6, side * (T.FIELD.h / 2 + 7.4)), M.accent);
    g.add(shade);
  }
  return { group: g, seating, spectators };
}

/** Suites or club seats on a zone with no deck: a glass box standing on the bowl's rim. */
function buildSuiteBox(
  frame: THREE.Matrix4,
  len: number,
  outer: number,
  top: number,
  shell: number,
  levels: number,
  M: Mats,
  b: T.Brand,
) {
  const g = new THREE.Group(),
    d0 = outer - 3,
    d1 = shell,
    h = 3.6 * levels,
    w = len * 0.6;
  const body = solid(
    box(d1 - d0, h + 0.6, w, (d0 + d1) / 2, top + 1.1 + (h + 0.6) / 2, 0),
    M.concrete,
  );
  body.applyMatrix4(frame);
  g.add(body);
  const gl = new THREE.PlaneGeometry(w - 1, h - 0.6);
  gl.rotateY(-Math.PI / 2);
  const uv = gl.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 8), uv.getY(i) * levels * 0.8);
  gl.translate(d0 - 0.05, top + 1.1 + h / 2 + 0.3, 0);
  gl.applyMatrix4(frame);
  g.add(new THREE.Mesh(gl, M.glass));
  const ribbon = new THREE.PlaneGeometry(w - 1, 0.9);
  ribbon.rotateY(-Math.PI / 2);
  ribbon.translate(d0 - 0.08, top + 1.1 + h + 0.15, 0);
  ribbon.applyMatrix4(frame);
  const rt = T.ribbonTexture(b);
  g.add(
    new THREE.Mesh(
      ribbon,
      new THREE.MeshStandardMaterial({
        map: rt,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: rt,
        emissiveIntensity: 0.9,
      }),
    ),
  );
  return g;
}

/** A one-season job on a part of the stadium: scaffolding up its face and a fenced work yard. */
function buildWorkSite(frame: THREE.Matrix4, len: number, face: number, height: number, M: Mats) {
  const g = new THREE.Group(),
    P = (d: number, y: number, s: number) => new THREE.Vector3(d, y, s).applyMatrix4(frame),
    turn = new THREE.Quaternion().setFromRotationMatrix(frame),
    span = len * 0.6,
    h = height * 0.85,
    sc: { matrix: THREE.Matrix4 }[] = [],
    boards: { matrix: THREE.Matrix4 }[] = [];
  // scaffolding: standards every two meters, ledgers every two, planks on each lift
  for (let s = -span / 2; s <= span / 2; s += 2)
    for (const d of [face + 0.8, face + 2.2])
      sc.push({ matrix: beam(P(d, 0, s), P(d, h, s), 0.08) });
  for (let y = 2; y <= h; y += 2) {
    for (const d of [face + 0.8, face + 2.2])
      sc.push({ matrix: beam(P(d, y, -span / 2), P(d, y, span / 2), 0.07) });
    boards.push({
      matrix: new THREE.Matrix4().compose(
        P(face + 1.5, y - 0.05, 0),
        turn,
        new THREE.Vector3(1.4, 0.08, span),
      ),
    });
  }
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.steel, sc, false));
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.primer, boards));
  // the yard: dirt, a fence, site boxes and stacked materials
  const yard = 16,
    d0 = face + 6;
  const dirt = solid(new THREE.BoxGeometry(yard, 0.1, span * 0.7), M.dirt);
  dirt.position.copy(P(d0 + yard / 2, 0.05, 0));
  dirt.quaternion.copy(turn);
  g.add(dirt);
  const fence: { matrix: THREE.Matrix4 }[] = [];
  for (const [a, b] of [
    [P(d0, 0.9, -span * 0.35), P(d0 + yard, 0.9, -span * 0.35)],
    [P(d0, 0.9, span * 0.35), P(d0 + yard, 0.9, span * 0.35)],
    [P(d0 + yard, 0.9, -span * 0.35), P(d0 + yard, 0.9, span * 0.35)],
  ])
    fence.push({ matrix: beam(a, b, 0.08) });
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.steel, fence, false));
  const boxes: { matrix: THREE.Matrix4 }[] = [];
  for (const [d, s, l] of [
    [d0 + 4, -span * 0.22, 6],
    [d0 + 4, -span * 0.22 + 7, 6],
    [d0 + 11, span * 0.15, 12],
  ] as const)
    boxes.push({
      matrix: new THREE.Matrix4().compose(P(d, 1.3, s), turn, new THREE.Vector3(2.4, 2.6, l)),
    });
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.craneYellow, boxes));
  return g;
}

/** An upper deck going up: steel frame, some precast risers in place, cranes and a fenced yard. */
function buildConstruction(
  frame: THREE.Matrix4,
  len: number,
  profile: [number, number][],
  yTop: number,
  end: number,
  back: number,
  M: Mats,
  deckRows: number,
  tread: number,
  rise: number,
) {
  const g = new THREE.Group();
  const steel: { matrix: THREE.Matrix4 }[] = [],
    primer: { matrix: THREE.Matrix4 }[] = [];
  const P = (d: number, y: number, s: number) => new THREE.Vector3(d, y, s).applyMatrix4(frame);
  const front = profile[0][0],
    base = profile[0][1];
  const rake = (d: number) => base + 1.5 + ((d - front) / tread) * rise;
  // bents every 8 m: columns and a raking beam
  for (let s = -len / 2 + 2; s <= len / 2 - 2; s += 8) {
    for (const d of [front + 6, front + 13, back - 1])
      steel.push({ matrix: beam(P(d, 0, s), P(d, d >= back - 1 ? yTop + 1 : rake(d), s), 0.9) });
    primer.push({ matrix: beam(P(front, base, s), P(end, yTop, s), 1.1) });
    primer.push({ matrix: beam(P(front + 6, base - 2, s), P(back - 1, base - 2, s), 0.8) });
    // diagonal bracing
    if (Math.round((s + len / 2) / 8) % 2 === 0)
      steel.push({ matrix: beam(P(front + 6, 2, s), P(front + 13, rake(front + 13), s), 0.4) });
  }
  // runners between bents
  for (const d of [front + 6, front + 13, back - 1])
    for (const y of [base - 2, rake(d)])
      primer.push({ matrix: beam(P(d, y, -len / 2 + 2), P(d, y, len / 2 - 2), 0.5) });
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.girder, steel));
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.primer, primer));
  // precast risers placed on the first part of the run
  const risers: { matrix: THREE.Matrix4 }[] = [];
  for (let i = 0; i < deckRows; i++) {
    const d = front + i * tread + tread / 2,
      y = base + 1.5 + i * rise,
      done = len * (0.38 - i * 0.004);
    risers.push({
      matrix: new THREE.Matrix4().compose(
        P(d, y - 0.15, -len / 2 + done / 2),
        new THREE.Quaternion().setFromRotationMatrix(frame),
        new THREE.Vector3(tread + 0.02, rise + 0.3, done),
      ),
    });
  }
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.deck, risers));
  // scaffolding against the back
  const sc: { matrix: THREE.Matrix4 }[] = [];
  for (let s = -len / 4; s <= len / 4; s += 3)
    sc.push({ matrix: beam(P(back + 1.6, 0, s), P(back + 1.6, yTop * 0.45, s), 0.1) });
  for (let y = 2; y < yTop * 0.45; y += 2)
    sc.push({ matrix: beam(P(back + 1.6, y, -len / 4), P(back + 1.6, y, len / 4), 0.08) });
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.steel, sc, false));
  // tower crane beside the deck
  const tb = P(back + 16, 0, len * 0.25),
    th = yTop + 28;
  const lattice: { matrix: THREE.Matrix4 }[] = [];
  const mastW = 2.2;
  for (const [ox, oz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    lattice.push({
      matrix: beam(
        tb.clone().add(new THREE.Vector3((ox * mastW) / 2, 0, (oz * mastW) / 2)),
        tb.clone().add(new THREE.Vector3((ox * mastW) / 2, th, (oz * mastW) / 2)),
        0.25,
      ),
    });
  for (let y = 0; y < th; y += 2.4)
    for (const [a, c] of [
      [new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2.4, -1)],
      [new THREE.Vector3(1, 0, -1), new THREE.Vector3(1, 2.4, 1)],
      [new THREE.Vector3(1, 0, 1), new THREE.Vector3(-1, 2.4, 1)],
      [new THREE.Vector3(-1, 0, 1), new THREE.Vector3(-1, 2.4, -1)],
    ])
      lattice.push({
        matrix: beam(
          tb
            .clone()
            .add(a.clone().multiply(new THREE.Vector3(mastW / 2, 1, mastW / 2)))
            .add(new THREE.Vector3(0, y, 0)),
          tb
            .clone()
            .add(c.clone().multiply(new THREE.Vector3(mastW / 2, 1, mastW / 2)))
            .add(new THREE.Vector3(0, y, 0)),
          0.12,
        ),
      });
  // the jib reaches back over the deck
  const jibDir = P(front, 0, len * 0.1)
      .sub(tb)
      .setY(0)
      .normalize(),
    top = tb.clone().add(new THREE.Vector3(0, th, 0)),
    jibEnd = top.clone().addScaledVector(jibDir, 62),
    counter = top.clone().addScaledVector(jibDir, -18);
  for (const off of [-0.9, 0.9]) {
    const side = new THREE.Vector3(-jibDir.z, 0, jibDir.x).multiplyScalar(off);
    lattice.push({ matrix: beam(top.clone().add(side), jibEnd.clone().add(side), 0.25) });
    lattice.push({ matrix: beam(counter.clone().add(side), top.clone().add(side), 0.3) });
  }
  lattice.push({ matrix: beam(top.clone().add(new THREE.Vector3(0, 1.8, 0)), jibEnd, 0.18) });
  for (let k = 3; k < 62; k += 3) {
    const a = top.clone().addScaledVector(jibDir, k);
    lattice.push({
      matrix: beam(
        a,
        a
          .clone()
          .add(new THREE.Vector3(0, 1.8, 0))
          .addScaledVector(jibDir, 1.5),
        0.12,
      ),
    });
  }
  lattice.push({ matrix: beam(top, top.clone().add(new THREE.Vector3(0, 7, 0)), 0.6) });
  lattice.push({
    matrix: beam(
      top.clone().add(new THREE.Vector3(0, 7, 0)),
      jibEnd.clone().addScaledVector(jibDir, -20),
      0.08,
    ),
  });
  lattice.push({ matrix: beam(top.clone().add(new THREE.Vector3(0, 7, 0)), counter, 0.08) });
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.craneYellow, lattice));
  // counterweights, the cab and the hook
  const cw = solid(box(4, 3, 2.6), M.concrete);
  cw.position.copy(counter).add(new THREE.Vector3(0, -1.6, 0));
  cw.lookAt(top.clone().setY(cw.position.y));
  g.add(cw);
  const cab = solid(box(2.4, 2.4, 2.4), M.craneYellow);
  cab.position
    .copy(top)
    .add(new THREE.Vector3(0, -1.4, 0))
    .addScaledVector(jibDir, 2);
  g.add(cab);
  const hookAt = top.clone().addScaledVector(jibDir, 44);
  const cable = solid(new THREE.CylinderGeometry(0.05, 0.05, 1, 4), M.darkSteel);
  cable.applyMatrix4(beam(hookAt, hookAt.clone().setY(yTop - 2), 1));
  g.add(cable);
  const load = solid(box(tread * 1.0, 0.7, 12), M.deck);
  load.position.copy(hookAt).setY(yTop - 3);
  load.quaternion.setFromRotationMatrix(frame);
  g.add(load);
  // the work yard: dirt, a fence, site trailers and stacked risers
  const yardG = new THREE.PlaneGeometry(48, len + 30);
  yardG.rotateX(-Math.PI / 2);
  yardG.translate(back + 22, 0.06, 0);
  yardG.applyMatrix4(frame);
  const yard = new THREE.Mesh(yardG, M.dirt);
  yard.receiveShadow = true;
  g.add(yard);
  const fz = len / 2 + 14,
    fenceMat = new THREE.MeshStandardMaterial({ color: '#3b4a3f', roughness: 0.9 });
  for (const f of [
    box(44, 2.2, 0.1, back + 24, 1.1, -fz),
    box(44, 2.2, 0.1, back + 24, 1.1, fz),
    box(0.1, 2.2, 2 * fz, back + 46, 1.1, 0),
  ]) {
    f.applyMatrix4(frame);
    g.add(solid(f, fenceMat));
  }
  const trailers: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
  for (let k = 0; k < 4; k++)
    trailers.push({
      matrix: new THREE.Matrix4().compose(
        P(back + 38, 1.6, -len / 2 + 6 + k * 4),
        new THREE.Quaternion().setFromRotationMatrix(frame),
        new THREE.Vector3(12, 2.8, 3.2),
      ),
      color: new THREE.Color(k % 2 ? '#cfc6ae' : '#bdb49b'),
    });
  g.add(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.7 }),
      trailers,
    ),
  );
  const stacks: { matrix: THREE.Matrix4 }[] = [];
  for (let k = 0; k < 6; k++)
    for (let h = 0; h < 3; h++)
      stacks.push({
        matrix: new THREE.Matrix4().compose(
          P(back + 18 + h * 0.0, 0.4 + h * 0.75, len * 0.05 + k * 5),
          new THREE.Quaternion().setFromRotationMatrix(frame),
          new THREE.Vector3(1.6, 0.7, 4.5),
        ),
      });
  g.add(instanced(new THREE.BoxGeometry(1, 1, 1), M.deck, stacks));
  return g;
}
