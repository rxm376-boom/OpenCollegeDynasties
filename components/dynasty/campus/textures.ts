// Canvas-drawn textures for the campus: the field, the court, boards, banners, facades and roofs.
// Everything is drawn from the school's colors and logo, so every school's campus is its own.
import * as THREE from 'three';
import { COURT as LIVE_COURT } from '../../../lib/dynasty/live/hoops';

export type Brand = {
  name: string;
  abbr: string;
  nickname: string;
  primary: string;
  secondary: string;
  logo: HTMLImageElement | null;
};

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
};

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finish(c: HTMLCanvasElement, repeat = false, aniso = 16) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Adds fine grain so flat paint and grass don't look like plastic. */
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed = 1) {
  const img = ctx.getImageData(0, 0, w, h),
    d = img.data,
    r = rng(seed);
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

export function luminance(hex: string) {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** The school's second color, or white when it is too close to the first to read on it. */
export function accent(b: Brand) {
  return Math.abs(luminance(b.primary) - luminance(b.secondary)) < 0.18 ? '#ffffff' : b.secondary;
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  b: Brand,
  x: number,
  y: number,
  size: number,
  rot = 0,
) {
  if (!b.logo) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const ar = b.logo.width / b.logo.height,
    w = ar >= 1 ? size : size * ar,
    h = ar >= 1 ? size / ar : size;
  ctx.drawImage(b.logo, -w / 2, -h / 2, w, h);
  ctx.restore();
}

const DISPLAY = '"Arial Black", "Helvetica Neue", Arial, sans-serif';

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number) {
  ctx.font = `900 ${size}px ${DISPLAY}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) ctx.font = `900 ${Math.floor((size * maxW) / w)}px ${DISPLAY}`;
}

// ---- Football field --------------------------------------------------------------------------
/** The turf surface in meters: the field plus its sideline and end apron. */
export const TURF = { w: 130, h: 72 };
export const FIELD = { w: 109.728, h: 48.768 };
const YD = 0.9144;

export function fieldTexture(b: Brand) {
  const PX = 32,
    [c, ctx] = canvas(Math.round(TURF.w * PX), Math.round(TURF.h * PX));
  ctx.scale(PX, PX);
  const fx = (TURF.w - FIELD.w) / 2,
    fy = (TURF.h - FIELD.h) / 2;
  // apron
  ctx.fillStyle = '#2f6a2c';
  ctx.fillRect(0, 0, TURF.w, TURF.h);
  // mowing stripes, five yards wide, across the whole turf
  for (let i = -4; i < 30; i++) {
    ctx.fillStyle = i % 2 ? '#3b8034' : '#347530';
    ctx.fillRect(fx + 10 * YD + i * 5 * YD, fy - 4, 5 * YD, FIELD.h + 8);
  }
  // end zones
  const ez = 10 * YD;
  ctx.fillStyle = b.primary;
  ctx.fillRect(fx, fy, ez, FIELD.h);
  ctx.fillRect(fx + FIELD.w - ez, fy, ez, FIELD.h);
  const ink = accent(b);
  for (const [cx, rot, word] of [
    [fx + ez / 2, -Math.PI / 2, b.name.toUpperCase()],
    [fx + FIELD.w - ez / 2, Math.PI / 2, b.nickname.toUpperCase()],
  ] as const) {
    ctx.save();
    ctx.translate(cx, fy + FIELD.h / 2);
    ctx.rotate(rot);
    fitText(ctx, word, FIELD.h * 0.78, 5.4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 0.35;
    ctx.strokeStyle = '#ffffff';
    ctx.lineJoin = 'round';
    ctx.strokeText(word, 0, 0.2);
    ctx.fillStyle = ink;
    ctx.fillText(word, 0, 0.2);
    ctx.restore();
  }
  // white border, six feet wide
  ctx.strokeStyle = '#f4f4f0';
  ctx.lineWidth = 1.83;
  ctx.strokeRect(fx - 0.915, fy - 0.915, FIELD.w + 1.83, FIELD.h + 1.83);
  // coaching boxes (dashed)
  ctx.setLineDash([0.9, 0.9]);
  ctx.lineWidth = 0.12;
  ctx.strokeRect(fx + ez + 25 * YD, fy - 6.5, 50 * YD, 4.4);
  ctx.strokeRect(fx + ez + 25 * YD, fy + FIELD.h + 2.1, 50 * YD, 4.4);
  ctx.setLineDash([]);
  // goal lines and yard lines
  ctx.fillStyle = '#f7f7f2';
  for (let yd = 0; yd <= 100; yd += 5) {
    const x = fx + ez + yd * YD;
    ctx.fillRect(x - 0.07, fy, 0.14, FIELD.h);
  }
  // one-yard ticks: at the sidelines and on both hashes
  const hash = 18.29;
  for (let yd = 1; yd < 100; yd++) {
    if (yd % 5 === 0) continue;
    const x = fx + ez + yd * YD;
    for (const y of [fy + 0.25, fy + FIELD.h - 0.85, fy + hash - 0.3, fy + FIELD.h - hash - 0.3])
      ctx.fillRect(x - 0.05, y, 0.1, 0.6);
  }
  // numbers, six feet tall, tops nine yards in from the sideline
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 1.95px ${'"Arial Narrow", Arial, sans-serif'}`;
  for (let yd = 10; yd <= 90; yd += 10) {
    const n = String(yd <= 50 ? yd : 100 - yd),
      x = fx + ez + yd * YD;
    for (const [y, rot] of [
      [fy + FIELD.h - 9 * YD + 0.9, 0],
      [fy + 9 * YD - 0.9, Math.PI],
    ] as const) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = '#f7f7f2';
      ctx.fillText(n.split('').join(' '), 0, 0);
      // direction arrow toward the nearer goal
      if (yd !== 50) {
        const dir = yd < 50 ? -1 : 1,
          ax = dir * 1.9 * (rot ? -1 : 1);
        ctx.beginPath();
        ctx.moveTo(ax + dir * 0.35 * (rot ? -1 : 1), -0.25);
        ctx.lineTo(ax - dir * 0.15 * (rot ? -1 : 1), -0.55);
        ctx.lineTo(ax - dir * 0.15 * (rot ? -1 : 1), 0.05);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }
  // midfield logo
  drawLogo(ctx, b, fx + FIELD.w / 2, fy + FIELD.h / 2, 13);
  // small logos on the 25s
  for (const yd of [25, 75]) drawLogo(ctx, b, fx + ez + yd * YD, fy + FIELD.h / 2, 5.2);
  grain(ctx, c.width, c.height, 14, 7);
  return finish(c);
}

// ---- Basketball court ------------------------------------------------------------------------
export const COURT = { ...LIVE_COURT, apron: 2.6 };

export function courtTexture(b: Brand) {
  const W = COURT.w + COURT.apron * 2,
    H = COURT.h + COURT.apron * 2,
    PX = 72,
    [c, ctx] = canvas(Math.round(W * PX), Math.round(H * PX));
  const r = rng(3);
  // maple boards
  const board = 0.057 * 1.6;
  for (let y = 0; y < H; y += board) {
    let x = -r() * 3;
    while (x < W) {
      const len = 1.2 + r() * 2.4,
        tone = 205 + Math.round(r() * 26),
        g = Math.round(tone * 0.74),
        bl = Math.round(tone * 0.47);
      ctx.fillStyle = `rgb(${tone},${g},${bl})`;
      ctx.fillRect(x * PX, y * PX, len * PX, board * PX + 0.5);
      ctx.fillStyle = 'rgba(70,40,10,0.25)';
      ctx.fillRect(x * PX, y * PX, 1, board * PX);
      x += len;
    }
    ctx.fillStyle = 'rgba(80,45,15,0.18)';
    ctx.fillRect(0, y * PX, W * PX, 1);
  }
  grain(ctx, c.width, c.height, 10, 9);
  ctx.scale(PX, PX);
  const ox = COURT.apron,
    oy = COURT.apron,
    ink = accent(b);
  // painted apron in the school's color
  ctx.fillStyle = b.primary;
  ctx.fillRect(0, 0, W, oy);
  ctx.fillRect(0, H - oy, W, oy);
  ctx.fillRect(0, 0, ox, H);
  ctx.fillRect(W - ox, 0, ox, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [y, rot, word] of [
    [H - oy / 2, 0, b.name.toUpperCase()],
    [oy / 2, Math.PI, b.nickname.toUpperCase()],
  ] as const) {
    ctx.save();
    ctx.translate(W / 2, y);
    ctx.rotate(rot);
    fitText(ctx, word, COURT.w * 0.6, 1.5);
    ctx.fillStyle = ink;
    ctx.fillText(word, 0, 0.05);
    ctx.restore();
  }
  for (const [x, rot] of [
    [ox / 2, -Math.PI / 2],
    [W - ox / 2, Math.PI / 2],
  ] as const) {
    ctx.save();
    ctx.translate(x, H / 2);
    ctx.rotate(rot);
    fitText(ctx, b.abbr, COURT.h * 0.6, 1.5);
    ctx.fillStyle = ink;
    ctx.fillText(b.abbr, 0, 0.05);
    ctx.restore();
  }
  // lanes painted, with a stained lighter tone between
  const laneW = 3.66,
    laneL = 5.79;
  ctx.fillStyle = b.primary;
  ctx.globalAlpha = 0.92;
  ctx.fillRect(ox, oy + COURT.h / 2 - laneW / 2, laneL, laneW);
  ctx.fillRect(ox + COURT.w - laneL, oy + COURT.h / 2 - laneW / 2, laneL, laneW);
  ctx.globalAlpha = 1;
  // lines
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 0.05;
  ctx.strokeRect(ox, oy, COURT.w, COURT.h);
  ctx.beginPath();
  ctx.moveTo(ox + COURT.w / 2, oy);
  ctx.lineTo(ox + COURT.w / 2, oy + COURT.h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ox + COURT.w / 2, oy + COURT.h / 2, 1.83, 0, Math.PI * 2);
  ctx.stroke();
  for (const side of [0, 1]) {
    const bx = side ? ox + COURT.w - 1.6 : ox + 1.6,
      dir = side ? -1 : 1,
      cy = oy + COURT.h / 2;
    ctx.strokeRect(side ? ox + COURT.w - laneL : ox, cy - laneW / 2, laneL, laneW);
    ctx.beginPath();
    ctx.arc(side ? ox + COURT.w - laneL : ox + laneL, cy, 1.83, 0, Math.PI * 2);
    ctx.stroke();
    // three-point line: straight in the corners, then the arc
    const R = 6.75,
      corner = 6.6,
      a = Math.asin(corner / R);
    ctx.beginPath();
    ctx.moveTo(side ? ox + COURT.w : ox, cy - corner);
    ctx.lineTo(bx + dir * R * Math.cos(a), cy - corner);
    if (side) ctx.arc(bx, cy, R, Math.PI + a, Math.PI - a, true);
    else ctx.arc(bx, cy, R, -a, a);
    ctx.lineTo(side ? ox + COURT.w : ox, cy + corner);
    ctx.stroke();
    ctx.beginPath();
    if (side) ctx.arc(bx, cy, 1.22, Math.PI / 2, (3 * Math.PI) / 2);
    else ctx.arc(bx, cy, 1.22, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
  }
  drawLogo(ctx, b, ox + COURT.w / 2, oy + COURT.h / 2, 4.6);
  return finish(c);
}

// ---- Boards and signs ------------------------------------------------------------------------
/** A video board's picture: the school's colors, logo and name, with the LED grid. */
export function boardTexture(b: Brand, w = 2048, h = 768) {
  const [c, ctx] = canvas(w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, b.primary);
  g.addColorStop(1, new THREE.Color(b.primary).multiplyScalar(0.35).getStyle());
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // diagonal speed stripes
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let i = -4; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(i * w * 0.12, h);
    ctx.lineTo(i * w * 0.12 + h * 0.6, 0);
    ctx.lineTo(i * w * 0.12 + h * 0.6 + w * 0.04, 0);
    ctx.lineTo(i * w * 0.12 + w * 0.04, h);
    ctx.fill();
  }
  drawLogo(ctx, b, h * 0.55, h / 2, h * 0.78);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  fitText(ctx, b.name.toUpperCase(), w - h * 1.15 - 40, h * 0.34);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(b.name.toUpperCase(), h * 1.1, h * 0.52);
  fitText(ctx, b.nickname.toUpperCase(), w - h * 1.15 - 40, h * 0.2);
  ctx.fillStyle = accent(b);
  ctx.fillText(b.nickname.toUpperCase(), h * 1.1, h * 0.8);
  // LED grid
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
  return finish(c);
}

/** The ribbon board along a fascia: the school's name repeated on its color. */
export function ribbonTexture(b: Brand) {
  const [c, ctx] = canvas(2048, 64);
  ctx.fillStyle = b.primary;
  ctx.fillRect(0, 0, 2048, 64);
  ctx.textBaseline = 'middle';
  ctx.font = `900 40px ${DISPLAY}`;
  const word = `${b.name.toUpperCase()}  •  ${b.nickname.toUpperCase()}  •  `,
    ww = ctx.measureText(word).width,
    n = Math.max(1, Math.round(2048 / ww)),
    k = 2048 / (n * ww);
  // squeeze the words so a whole number of them fills the strip and its ends meet
  ctx.setTransform(k, 0, 0, 1, 0, 0);
  ctx.fillStyle = accent(b);
  for (let i = 0; i < n; i++) ctx.fillText(word, i * ww, 34);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const t = finish(c, true);
  return t;
}

/** A hanging banner: color, logo and the school's short name. */
export function bannerTexture(b: Brand) {
  const [c, ctx] = canvas(256, 768);
  ctx.fillStyle = b.primary;
  ctx.fillRect(0, 0, 256, 768);
  ctx.fillStyle = accent(b);
  ctx.fillRect(0, 0, 256, 18);
  ctx.fillRect(0, 750, 256, 18);
  ctx.fillRect(0, 40, 256, 6);
  drawLogo(ctx, b, 128, 300, 200);
  ctx.save();
  ctx.translate(128, 560);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  fitText(ctx, b.abbr, 220, 96);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(b.abbr, 0, 0);
  ctx.restore();
  return finish(c);
}

/** A sign on a building: logo then name, light letters on the school's color. */
export function signTexture(b: Brand, line: string, w = 2048, h = 320) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = b.primary;
  ctx.fillRect(0, 0, w, h);
  drawLogo(ctx, b, h * 0.6, h / 2, h * 0.8);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  fitText(ctx, line.toUpperCase(), w - h * 1.3 - 30, h * 0.46);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(line.toUpperCase(), h * 1.2, h * 0.54);
  return finish(c);
}

/** Just the logo on a clear background (for plates, center court decals and the like). */
export function logoTexture(b: Brand, size = 512) {
  const [c, ctx] = canvas(size, size);
  drawLogo(ctx, b, size / 2, size / 2, size * 0.96);
  return finish(c);
}

// ---- Facades and roofs -----------------------------------------------------------------------
/**
 * A curtain wall: two floors of tall panes with a dark spandrel between them, tinted like the
 * sky it reflects, with a few panes lit from inside. Repeats every 8 m by 7 m.
 */
export function glassTexture(seed = 1, lit = 0.05) {
  const [c, ctx] = canvas(512, 448),
    r = rng(seed);
  for (let f = 0; f < 2; f++) {
    const y0 = f * 224;
    for (let x = 0; x < 6; x++) {
      const on = r() < lit,
        g = ctx.createLinearGradient(0, y0, 0, y0 + 190),
        v = r() * 14;
      if (on) {
        g.addColorStop(0, '#c9a874');
        g.addColorStop(1, '#8c6c44');
      } else {
        g.addColorStop(0, `rgb(${120 + v},${140 + v},${160 + v})`);
        g.addColorStop(0.55, `rgb(${78 + v},${94 + v},${112 + v})`);
        g.addColorStop(1, `rgb(${60 + v},${72 + v},${86 + v})`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(x * 85.33 + 2, y0 + 2, 81.33, 186);
    }
    // spandrel
    ctx.fillStyle = '#2c3138';
    ctx.fillRect(0, y0 + 190, 512, 34);
  }
  ctx.fillStyle = '#8e969e';
  for (let x = 0; x <= 6; x++) ctx.fillRect(x * 85.33 - 2, 0, 4, 448);
  for (let f = 0; f <= 2; f++) ctx.fillRect(0, f * 224 - 2, 512, 4);
  return finish(c, true);
}

/** Which parts of the glass texture glow: only the lit panes. */
export function glassGlow(seed = 1, lit = 0.05) {
  const [c, ctx] = canvas(512, 448),
    r = rng(seed);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 512, 448);
  for (let f = 0; f < 2; f++)
    for (let x = 0; x < 6; x++) {
      const on = r() < lit;
      r();
      if (on) {
        ctx.fillStyle = '#ffd9a0';
        ctx.fillRect(x * 85.33 + 2, f * 224 + 2, 81.33, 186);
      }
    }
  return finish(c, true);
}

export function glassRoughness() {
  const [c, ctx] = canvas(64, 56);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(0, 0, 64, 56);
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 23.75, 64, 4.25);
  ctx.fillRect(0, 51.75, 64, 4.25);
  for (let x = 0; x <= 6; x++) ctx.fillRect(x * 10.67 - 0.5, 0, 1, 56);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Brick in running bond, with mortar. Repeats every 4 m by 4 m. */
export function brickTexture(base = '#8c4a35', seed = 2) {
  const [c, ctx] = canvas(512, 512),
    r = rng(seed),
    col = new THREE.Color(base);
  ctx.fillStyle = '#b9ad9c';
  ctx.fillRect(0, 0, 512, 512);
  const bh = 512 / 60,
    bw = 512 / 18;
  for (let y = 0; y < 60; y++)
    for (let x = -1; x < 19; x++) {
      const k = 0.82 + r() * 0.3,
        cc = col.clone().multiplyScalar(k);
      ctx.fillStyle = cc.getStyle();
      ctx.fillRect(x * bw + (y % 2 ? bw / 2 : 0) + 1, y * bh + 1, bw - 2, bh - 1.6);
    }
  return finish(c, true);
}

/** Precast concrete panels with joints and a light stain. Repeats. */
export function concreteTexture(seed = 3, tone = 178) {
  const [c, ctx] = canvas(512, 512),
    r = rng(seed);
  ctx.fillStyle = `rgb(${tone},${tone - 3},${tone - 8})`;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const v = tone - 20 + r() * 34;
    ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},0.18)`;
    ctx.beginPath();
    ctx.arc(r() * 512, r() * 512, 6 + r() * 40, 0, Math.PI * 2);
    ctx.fill();
  }
  grain(ctx, 512, 512, 16, seed);
  ctx.fillStyle = 'rgba(40,40,40,0.35)';
  ctx.fillRect(0, 0, 512, 2);
  ctx.fillRect(0, 0, 2, 512);
  ctx.fillRect(256, 0, 2, 512);
  return finish(c, true);
}

/** A standing-seam metal roof. Repeats. */
export function seamTexture(tone = '#b9bec4') {
  const [c, ctx] = canvas(256, 256),
    col = new THREE.Color(tone);
  ctx.fillStyle = tone;
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = col.clone().multiplyScalar(1.12).getStyle();
    ctx.fillRect(x, 0, 2, 256);
    ctx.fillStyle = col.clone().multiplyScalar(0.8).getStyle();
    ctx.fillRect(x + 2, 0, 1, 256);
  }
  grain(ctx, 256, 256, 8, 4);
  return finish(c, true);
}

/** Grass with soft patches, for the grounds. Repeats. */
export function lawnTexture() {
  const [c, ctx] = canvas(512, 512),
    r = rng(5);
  ctx.fillStyle = '#5d7140';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const g = 90 + r() * 50;
    ctx.fillStyle = `rgba(${g * 0.7},${g},${g * 0.48},0.2)`;
    ctx.beginPath();
    ctx.arc(r() * 512, r() * 512, 4 + r() * 30, 0, Math.PI * 2);
    ctx.fill();
  }
  grain(ctx, 512, 512, 22, 5);
  return finish(c, true);
}

/** Asphalt with grain. Repeats. */
export function asphaltTexture() {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#3d3f42';
  ctx.fillRect(0, 0, 256, 256);
  grain(ctx, 256, 256, 30, 6);
  return finish(c, true);
}

/** Paving slabs for plazas. Repeats. */
export function pavingTexture() {
  const [c, ctx] = canvas(256, 256),
    r = rng(8);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const v = 150 + Math.round(r() * 14);
      ctx.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      ctx.fillRect(x * 32, y * 32, 31, 31);
    }
  grain(ctx, 256, 256, 12, 8);
  return finish(c, true);
}

/** A practice field: plain turf stripes and lines with the logo. */
export function practiceFieldTexture(b: Brand) {
  const PX = 12,
    [c, ctx] = canvas(Math.round(TURF.w * PX), Math.round(TURF.h * PX));
  ctx.scale(PX, PX);
  const fx = (TURF.w - FIELD.w) / 2,
    fy = (TURF.h - FIELD.h) / 2;
  ctx.fillStyle = '#2f6a2c';
  ctx.fillRect(0, 0, TURF.w, TURF.h);
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = i % 2 ? '#3c8236' : '#357631';
    ctx.fillRect(fx + i * 5 * YD, fy, 5 * YD, FIELD.h);
  }
  ctx.fillStyle = '#f2f2ee';
  for (let yd = 0; yd <= 120; yd += 5) ctx.fillRect(fx + yd * YD - 0.08, fy, 0.16, FIELD.h);
  ctx.strokeStyle = '#f2f2ee';
  ctx.lineWidth = 0.3;
  ctx.strokeRect(fx, fy, FIELD.w, FIELD.h);
  drawLogo(ctx, b, TURF.w / 2, TURF.h / 2, 9);
  grain(ctx, c.width, c.height, 12, 11);
  return finish(c);
}

/** Curtain-wall glass that reflects the sky, with `lit` of its panes glowing. */
export function glassMaterial(seed = 1, lit = 0.05, rx = 1, ry = 1) {
  const map = glassTexture(seed, lit),
    glow = glassGlow(seed, lit),
    rough = glassRoughness();
  for (const t of [map, glow, rough]) t.repeat.set(rx, ry);
  return new THREE.MeshStandardMaterial({
    map,
    roughnessMap: rough,
    roughness: 1,
    metalness: 0.85,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: glow,
    emissiveIntensity: 0.45,
    envMapIntensity: 1.7,
  });
}

/** Construction tarp: wide panels with seams and a little wrinkle. Repeats. */
export function tarpTexture() {
  const [c, ctx] = canvas(512, 512),
    r = rng(23);
  ctx.fillStyle = '#7b8275';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i++) {
    const y = r() * 512,
      v = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
    ctx.fillStyle = v;
    ctx.fillRect(0, y, 512, 2 + r() * 8);
  }
  ctx.fillStyle = 'rgba(30,34,28,0.55)';
  for (let x = 0; x < 512; x += 128) ctx.fillRect(x, 0, 4, 512);
  ctx.fillStyle = 'rgba(230,230,220,0.35)';
  for (let x = 0; x < 512; x += 128) for (let y = 8; y < 512; y += 32) ctx.fillRect(x + 6, y, 3, 3);
  grain(ctx, 512, 512, 14, 23);
  return finish(c, true);
}
