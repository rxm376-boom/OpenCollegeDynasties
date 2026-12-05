// Takes a still picture of a campus: builds the scene, renders one shot, keeps the image and
// frees the GPU at once, so a screen holds pictures, never live WebGL contexts. With the image
// comes where each part of the venue sits in it, so the screen can mark the parts to tap.
import * as THREE from 'three';
import { campusView, arenaView, SHOTS, type Shot } from './scene';
import { brandOf } from './from-world';
import { zoneCenters } from './stadium';
import { courtZoneCenters } from './arena';
import type { CampusSpec, StandZone } from './spec';

export type ShotName = keyof typeof SHOTS;
/** Where a part of the venue sits in the picture, as shares of its width and height. */
export type Spots = Partial<Record<StandZone, [number, number]>>;
export type Picture = { url: string; spots: Spots };
const cache = new Map<string, Promise<Picture>>();

export function picture(spec: CampusSpec, shot: ShotName, w: number, h: number): Promise<Picture> {
  const dpr = Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1),
    key = JSON.stringify([spec, shot, w, h, dpr]);
  let p = cache.get(key);
  if (!p) {
    p = take(spec, shot, w, h, dpr);
    cache.set(key, p);
    // keep the last few pictures only
    if (cache.size > 12) cache.delete(cache.keys().next().value!);
    p.catch(() => cache.delete(key));
  }
  return p;
}

/** Each part's place in the picture, left out when it falls behind the camera or off the frame. */
function spotsOf(camera: THREE.Camera, centers: Record<StandZone, THREE.Vector3> | null): Spots {
  if (!centers) return {};
  camera.updateMatrixWorld();
  const out: Spots = {};
  for (const [z, c] of Object.entries(centers) as [StandZone, THREE.Vector3][]) {
    const p = c.clone().project(camera),
      x = (p.x + 1) / 2,
      y = (1 - p.y) / 2;
    if (p.z < 1 && x > 0.06 && x < 0.94 && y > 0.08 && y < 0.92) out[z] = [x, y];
  }
  return out;
}

async function take(spec: CampusSpec, shot: ShotName, w: number, h: number, dpr: number) {
  const brand = await brandOf(spec),
    canvas = document.createElement('canvas');
  // let the screen paint its spinner before the build takes the main thread
  await new Promise((r) => setTimeout(r, 30));
  if (shot.startsWith('court')) {
    const v = arenaView(canvas, spec, brand, w, h, dpr);
    v.shoot(SHOTS[shot]);
    const url = canvas.toDataURL('image/jpeg', 0.88),
      spots = spotsOf(v.camera, courtZoneCenters(spec));
    v.dispose();
    return { url, spots };
  }
  const v = campusView(canvas, spec, brand, w, h, dpr);
  v.shoot(SHOTS[shot] as Shot);
  const url = canvas.toDataURL('image/jpeg', 0.88),
    spots = spotsOf(
      v.camera,
      shot.startsWith('stadium') && spec.stadium ? zoneCenters(spec) : null,
    );
  v.dispose();
  return { url, spots };
}
