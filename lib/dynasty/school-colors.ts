import data from './school-colors.json';
import { identityOf, origin } from './universe';
import * as DM from './det-math';
import { schoolFact as hoopsFact } from './hoops/data';
export type SchoolColors = { primary: string; secondary: string; ink: string };
export const SCHOOL_COLORS = data;
const palettes = data.schools as Record<string, SchoolColors>;
const custom = new Map<string, SchoolColors>();
const channels = (hex: string) =>
  [1, 3, 5].map((i) => {
    const v = (parseInt(hex.slice(i, i + 2), 16) || 0) / 255;
    return v <= 0.03928 ? v / 12.92 : DM.pow((v + 0.055) / 1.055, 2.4);
  });
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The contrast ratio of two colors, 1–21 (4.5 is readable small text). */
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const inkFor = (primary: string) =>
  contrast(primary, '#ffffff') >= contrast(primary, '#111111') ? '#ffffff' : '#111111';
/**
 * Text on a school's color: its own ink when that reads at small sizes, otherwise white or near
 * black, whichever reads better. Every card on school colors uses this, so no name or label is lost.
 */
export const readableInk = (primary: string, ink?: string) =>
  ink && contrast(primary, ink) >= 4.5 ? ink : inkFor(primary);
const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
const mix = (a: string, b: string, k: number) =>
  '#' +
  [1, 3, 5]
    .map((i) => {
      const x = parseInt(a.slice(i, i + 2), 16) || 0,
        y = parseInt(b.slice(i, i + 2), 16) || 0;
      return hex(x + (y - x) * k);
    })
    .join('');
/** The page background (tokens.css --bg). */
export const PAGE = '#17191c';
/** The card surface (tokens.css --surface). */
export const SURFACE = '#212429';
/** --shade and --glare in tokens.css, and the dark palette's muted text: what a stage is lit by
 * and the faintest words written on it. */
const SHADE = '#050608',
  GLARE = '#ffffff',
  STAGE_INK = '#b9bdc5';
/** The most glare that falls on any spot of a stage: the top-left light and one beam (page-frame.css). */
export const STAGE_GLARE = 0.14;
/**
 * The stage behind every dynasty screen (page-frame.css): the school's color darkened toward
 * --shade, 45% color at most, and darker still for a light color (a gold, a sky blue) until the
 * dark palette's muted text reads on it (4.5:1) even where the stage is lit brightest.
 */
export function stageOn(primary: string) {
  for (let k = 0.45; k > 0; k -= 0.05) {
    const x = mix(SHADE, primary, k);
    if (contrast(STAGE_INK, mix(x, GLARE, STAGE_GLARE)) >= 4.5) return x;
  }
  return SHADE;
}
/**
 * A school's color as an accent on the page (a main button, the selected tab, a title word): its
 * primary when that stands out from the page (3:1, the bar for controls and large text), else its
 * second color, else the primary blended toward white or black until it does.
 * Given several backgrounds (the page and its cards), it must stand out on all of them.
 */
export function accentOn(
  c: Pick<SchoolColors, 'primary' | 'secondary'>,
  page: string | readonly string[],
) {
  const pages = typeof page === 'string' ? [page] : page,
    reads = (x: string) => pages.every((p) => contrast(x, p) >= 3);
  for (const x of [c.primary, c.secondary]) if (/^#[0-9a-f]{6}$/i.test(x) && reads(x)) return x;
  const toward = luminance(pages[0]) < 0.2 ? '#ffffff' : '#000000';
  for (let k = 0.1; k < 1; k += 0.1) {
    const x = mix(c.primary, toward, k);
    if (reads(x)) return x;
  }
  return toward;
}
const readable = (c: SchoolColors): SchoolColors => ({ ...c, ink: readableInk(c.primary, c.ink) });
/** Team Builder schools bring their own colors. */
export function setCustomColors(list: { name: string; primary: string; secondary: string }[]) {
  custom.clear();
  for (const c of list)
    custom.set(c.name, { primary: c.primary, secondary: c.secondary, ink: inkFor(c.primary) });
}
/** A school's colors: Team Builder's, then the universe file's, then the game's own palette (a
 * basketball-only school's from the basketball data). */
export function schoolColors(name: string): SchoolColors {
  const own = custom.get(name);
  if (own) return own;
  const id = identityOf(name),
    hoops = palettes[origin(name)] ? undefined : hoopsFact(name),
    base =
      palettes[origin(name)] ||
      (hoops
        ? { primary: hoops.color, secondary: hoops.alt, ink: inkFor(hoops.color) }
        : { primary: '#444444', secondary: '#dddddd', ink: '#ffffff' });
  if (!id?.primary) return readable(base);
  return readable({
    primary: id.primary,
    secondary: id.secondary ?? base.secondary,
    ink: id.ink ?? inkFor(id.primary),
  });
}
