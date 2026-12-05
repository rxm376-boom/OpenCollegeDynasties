// Sample renders of one school's campus. Built by render.cjs; not part of the app bundle.
import {
  campusView,
  arenaView,
  SHOTS as GAME_SHOTS,
  type Shot,
} from '../../components/dynasty/campus/scene';
import type { CampusSpec } from '../../components/dynasty/campus/spec';

declare global {
  interface Window {
    __school: { name: string; abbr: string; nickname: string; primary: string; secondary: string; logo: string };
    __ready: Promise<void>;
    shoot: (name: string) => Promise<void>;
  }
}

const SHOTS: Record<string, Shot & { arena?: boolean }> = {
  campus: { position: [430, 300, -520], target: [30, 0, 120], fov: 36, focus: [60, 100], span: 1100 },
  stadium: { position: [230, 170, -250], target: [0, 10, 0], fov: 38, focus: [20, 0], span: 360 },
  inside: { position: [-92, 26, -63], target: [15, 2, 12], fov: 50, focus: [0, 0], span: 320 },
  construction: { position: [250, 75, -140], target: [110, 30, 0], fov: 40, focus: [130, 0], span: 260 },
  arena: { position: [40, 45, 150], target: [-30, 14, 270], fov: 40, focus: [0, 280], span: 300 },
  buildings: { position: [80, 120, 420], target: [300, 10, 150], fov: 42, focus: [250, 150], span: 500 },
  court: { position: [6, 16, -33], target: [0, 7, 0], fov: 56, focus: [0, 0], span: 0, arena: true },
  // the game's own shots of each part of the venue
  ...Object.fromEntries(
    Object.entries(GAME_SHOTS)
      .filter(([k]) => k.includes('-'))
      .map(([k, v]) => [k, { focus: [0, 0], span: 0, ...v, arena: k.startsWith('court') }]),
  ),
};

const spec: CampusSpec = {
  school: window.__school,
  stadium: {
    lowerRows: 60,
    zones: {
      south: { upper: 2, premium: 2 },
      north: { upper: 2, premium: 2 },
      east: { upper: 0, premium: 0, building: true, closed: true },
      west: { upper: 0, premium: 1, work: true, age: 26 },
    },
    students: 'east',
    section: 1,
    crowd: 0.85,
    videoBoard: 3,
    concourse: 2,
    lounge: 2,
    pressBox: true,
  },
  arena: {
    lowerRows: 24,
    zones: {
      south: { upper: 2, premium: 2 },
      north: { upper: 2, premium: 1, age: 24 },
      east: { upper: 1, premium: 0 },
      west: { upper: 0, premium: 1 },
    },
    students: 'west',
    section: 2,
    crowd: 0.8,
    building: null,
    videoBoard: 3,
    concourse: 2,
    lounge: 2,
  },
  training: 2,
  strength: 2,
  practice: 2,
  academic: 2,
};

async function boot() {
  const img = new Image();
  img.src = window.__school.logo;
  await img.decode();
  // upscale the small logo once so it stays sharp on the field and boards
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, 1024, 1024);
  const big = new Image();
  big.src = c.toDataURL();
  await big.decode();
  const brand = { ...window.__school, logo: big };
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  const w = window.innerWidth,
    h = window.innerHeight,
    dpr = Number(new URLSearchParams(location.search).get('dpr') || 1);
  let campus: ReturnType<typeof campusView> | null = null,
    arena: ReturnType<typeof arenaView> | null = null;
  window.shoot = async (name: string) => {
    const s = SHOTS[name];
    if (s.arena) {
      campus?.renderer.dispose();
      campus = null;
      arena ??= arenaView(canvas, spec, brand, w, h, dpr);
      arena.shoot(s);
    } else {
      campus ??= campusView(canvas, spec, brand, w, h, dpr);
      campus.shoot(s);
    }
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  };
}
window.__ready = boot();
