// Geometry helpers shared by the campus builders.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A rounded rectangle around a field or a court, offset outward by `d`. The path runs in eight
 * segments: south side, south-east corner, east end, north-east corner, north side, north-west
 * corner, west end, south-west corner. `u` is 0–8: the segment index plus how far along it.
 * Plan coordinates are (x, z) with the field's long axis on x and south at negative z.
 */
export class RoundedRect {
  constructor(
    readonly hx: number,
    readonly hz: number,
    readonly r: number,
  ) {}
  /** The point and outward normal at `u`, which wraps every eight segments, offset by `d`. */
  at(u: number, d: number) {
    const wrapped = ((u % 8) + 8) % 8,
      k = Math.floor(wrapped),
      f = wrapped - k,
      R = this.r + d,
      { hx, hz } = this;
    const corner = (cx: number, cz: number, a0: number) => {
      const a = a0 + f * (Math.PI / 2);
      return { x: cx + R * Math.cos(a), z: cz + R * Math.sin(a), nx: Math.cos(a), nz: Math.sin(a) };
    };
    switch (k) {
      case 0:
        return { x: -hx + f * 2 * hx, z: -hz - R, nx: 0, nz: -1 };
      case 1:
        return corner(hx, -hz, -Math.PI / 2);
      case 2:
        return { x: hx + R, z: -hz + f * 2 * hz, nx: 1, nz: 0 };
      case 3:
        return corner(hx, hz, 0);
      case 4:
        return { x: hx - f * 2 * hx, z: hz + R, nx: 0, nz: 1 };
      case 5:
        return corner(-hx, hz, Math.PI / 2);
      case 6:
        return { x: -hx - R, z: hz - f * 2 * hz, nx: -1, nz: 0 };
      default:
        return corner(-hx, -hz, Math.PI);
    }
  }
  /** Length of segment k at offset d. */
  segLength(k: number, d: number) {
    return k % 2 ? (Math.PI / 2) * (this.r + d) : k % 4 === 0 ? 2 * this.hx : 2 * this.hz;
  }
  /** Sample `u` values from u0 to u1: the ends of straight runs and many points on corners. */
  samples(u0 = 0, u1 = 8, perCorner = 28) {
    const out: number[] = [u0];
    for (let k = Math.floor(u0); k < Math.ceil(u1); k++) {
      const n = k % 2 ? perCorner : 1;
      for (let i = 1; i <= n; i++) {
        const u = k + i / n;
        if (u > u0 + 1e-6 && u < u1 - 1e-6) out.push(u);
      }
    }
    out.push(u1);
    return out;
  }
  /** Arc length from 0 to u at offset d. */
  length(u: number, d: number) {
    let s = 0;
    const k = Math.floor(u);
    for (let i = 0; i < k; i++) s += this.segLength(i, d);
    return s + (u - k) * this.segLength(k, d);
  }
  /** The u at arc length s (offset d). */
  uAt(s: number, d: number) {
    for (let k = 0; k < 8; k++) {
      const L = this.segLength(k, d);
      if (s <= L) return k + s / L;
      s -= L;
    }
    return 8;
  }
}

/**
 * A strip along the path. Each point of `profile` is (offset d, height y); the strip connects the
 * profile's points across the u samples, so a vertical wall is two points with the same d and a
 * flat tread is two points with the same y.
 */
export function pathStrip(
  path: RoundedRect,
  us: number[],
  profile: [number, number][],
  uvScale = 4,
) {
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const cols = profile.length;
  for (let j = 0; j < us.length; j++) {
    const u = us[j];
    let v = 0;
    for (let i = 0; i < cols; i++) {
      const [d, y] = profile[i],
        p = path.at(u, d);
      pos.push(p.x, y, p.z);
      if (i > 0)
        v += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]);
      uv.push(path.length(u, d) / uvScale, v / uvScale);
    }
  }
  for (let j = 0; j < us.length - 1; j++)
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i,
        b = a + 1,
        c = a + cols,
        e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** A 2D profile (d outward, y up) pulled straight along a run of length `len`. */
export function straightProfile(profile: [number, number][], len: number, closed = true) {
  const shape = new THREE.Shape(profile.map(([d, y]) => new THREE.Vector2(d, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: len,
    bevelEnabled: false,
    steps: 1,
  });
  if (!closed) g.clearGroups();
  g.translate(0, 0, -len / 2);
  return g;
}

/**
 * The matrix that stands a straight piece built in (d, y, run) space against a side of the bowl:
 * `n` is the outward direction in plan, `origin` the inner boundary point it measures d from.
 */
export function sideFrame(nx: number, nz: number, ox: number, oz: number) {
  const m = new THREE.Matrix4();
  // local X = outward, local Y = up, local Z = along the side
  m.makeBasis(
    new THREE.Vector3(nx, 0, nz),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(-nz, 0, nx),
  );
  m.setPosition(ox, 0, oz);
  return m;
}

export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

export function merge(gs: THREE.BufferGeometry[]) {
  const clean = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of clean) {
    if (!g.getAttribute('uv'))
      g.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2),
      );
    for (const k of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
  }
  return mergeGeometries(clean, false)!;
}

/** A mesh that casts and receives shadows. */
export function solid(g: THREE.BufferGeometry, m: THREE.Material) {
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Many copies of one shape, each with its own matrix and color. */
export function instanced(
  g: THREE.BufferGeometry,
  m: THREE.Material,
  items: { matrix: THREE.Matrix4; color?: THREE.Color }[],
  shadows = true,
) {
  const mesh = new THREE.InstancedMesh(g, m, Math.max(1, items.length));
  items.forEach((it, i) => {
    mesh.setMatrixAt(i, it.matrix);
    if (it.color) mesh.setColorAt(i, it.color);
  });
  mesh.count = items.length;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/** A beam from a to b with a square section. */
export function beam(a: THREE.Vector3, b: THREE.Vector3, size: number) {
  const len = a.distanceTo(b),
    m = new THREE.Matrix4(),
    q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      b.clone().sub(a).normalize(),
    );
  m.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(size, len, size));
  return m;
}
