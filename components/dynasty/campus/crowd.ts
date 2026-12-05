// What the stands share in both venues: which part of the bowl a seat is in, how worn its seats
// look, and the crowd in the school's colors that fills them to last season's attendance.
import * as THREE from 'three';
import type { StandZone } from './spec';
import * as T from './textures';
import { box, merge } from './geo';

export const ZONE_LIST: StandZone[] = ['south', 'north', 'east', 'west'];
/** The stretch of the bowl's path each part covers, in its u from 0 to 8, all the way around. */
export const ZONE_RANGE: Record<StandZone, [number, number]> = {
  south: [7.5, 9.5],
  east: [1.5, 3.5],
  north: [3.5, 5.5],
  west: [5.5, 7.5],
};
export function inZone(u: number, z: StandZone) {
  const [a, b] = ZONE_RANGE[z],
    w = ((u % 8) + 8) % 8;
  return b > 8 ? w >= a || w < b - 8 : w >= a && w < b;
}
export const zoneAt = (u: number): StandZone =>
  (['south', 'east', 'north', 'west'] as StandZone[]).find((z) => inZone(u, z)) ?? 'south';

/** Seats fade toward gray once a part is past ten seasons; a renovated part is bright again. */
const GRAY = new THREE.Color('#8f9193');
export function worn(c: THREE.Color, age: number) {
  return c.lerp(GRAY, Math.min(0.55, Math.max(0, age - 10) / 28));
}

/** A fan in a seat: a body and a head, about the size of a seated person. */
export const FAN = merge([
  box(0.38, 0.5, 0.26, 0, 0.72, -0.04),
  box(0.2, 0.22, 0.2, 0, 1.1, -0.04),
]);

/**
 * Fills seats with fans at the given share of the house: most in the school's primary color,
 * some in its second color and white, and the student section all in the second color.
 */
export function crowdOf(b: T.Brand, share: number, rand: () => number) {
  const primary = new THREE.Color(b.primary),
    second = new THREE.Color(T.accent(b)),
    white = new THREE.Color('#e9e6df'),
    dark = new THREE.Color('#2a2d33');
  return (
    seat: THREE.Matrix4,
    student: boolean,
    out: { matrix: THREE.Matrix4; color: THREE.Color }[],
  ) => {
    // students pack their end; everyone else comes at the house's share
    if (rand() >= (student ? Math.min(1, share + 0.2) : share)) return;
    const r = rand(),
      c = student
        ? r < 0.7
          ? second
          : r < 0.85
            ? white
            : primary
        : r < 0.55
          ? primary
          : r < 0.75
            ? second
            : r < 0.88
              ? white
              : dark;
    out.push({ matrix: seat, color: c.clone().multiplyScalar(0.8 + rand() * 0.3) });
  };
}
