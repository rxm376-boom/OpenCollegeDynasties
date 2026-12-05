// Walks the game as a player and measures contrast on every screen and tab, in light and dark:
// text against what it sits on (4.5:1, or 3:1 for large display type) and every filled or
// outlined button against its surroundings. See DESIGN_SYSTEM.md, Color ("Contrast").
// Run `pnpm dev`, then `node scripts/contrast-audit.cjs [school]`.
// It reads computed colors, so a selected tab's plate (drawn by ::before) and rows that rely on a
// shadow are judged by eye in the screenshots.
const { chromium } = require('playwright');

function AUDIT() {
  const parse = (c) => {
    if (!c) return null;
    let m = c.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
    if (m) return [+m[1] / 255, +m[2] / 255, +m[3] / 255, m[4] === undefined ? 1 : +m[4]];
    m = c.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    return null;
  };
  const over = (top, bot) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + bot[i] * (1 - a)).concat(1);
  };
  const lum = (c) => {
    const f = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const stops = (img) =>
    [...img.matchAll(/(rgba?\([^)]*\)|color\(srgb [^)]*\))/g)].map((m) => parse(m[1])).filter(Boolean);
  // background candidates behind an element: composite solid colors up the tree; gradients give several
  const behind = (el) => {
    let layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      const img = s.backgroundImage !== 'none' ? stops(s.backgroundImage).filter((c) => c[3] > 0.5) : [];
      const bg = parse(s.backgroundColor);
      if (img.length) { layers.push({ img }); }
      if (bg && bg[3] > 0) layers.push({ c: bg });
      if ((bg && bg[3] >= 1) || img.some((c) => c[3] >= 1)) break;
    }
    let base = [[1, 1, 1, 1]];
    for (let i = layers.length - 1; i >= 0; i--) {
      const L = layers[i];
      if (L.c) base = base.map((b) => over(L.c, b));
      else base = L.img.flatMap((c) => base.map((b) => over(c, b)));
    }
    return base;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight * 3) return false;
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.05) return false;
    }
    return true;
  };
  const out = [];
  const label = (el) => (el.innerText || el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const path = (el) => {
    const a = [];
    for (let n = el; n && a.length < 3; n = n.parentElement) a.unshift(n.tagName.toLowerCase() + (n.classList.length ? '.' + [...n.classList].slice(0, 2).join('.') : ''));
    return a.join('>');
  };
  // text contrast
  const walker = document.createTreeWalker(document.querySelector('.dynasty-app') || document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const t = walker.currentNode;
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el) || !visible(el) || el.closest('[disabled], [aria-disabled="true"], canvas, .sr-only, .skip-link')) continue;
    seen.add(el);
    const s = getComputedStyle(el);
    let fg = parse(s.color);
    if (!fg) continue;
    let op = 1;
    for (let n = el; n; n = n.parentElement) op *= +getComputedStyle(n).opacity;
    fg = [fg[0], fg[1], fg[2], fg[3] * op];
    const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const worst = Math.min(...behind(el).map((b) => ratio(over(fg, b), b)));
    if (worst < need) out.push(`text ${worst.toFixed(2)}<${need} "${label(el)}" ${path(el)}`);
  }
  // buttons stand out from what they sit on: fill or edge
  for (const b of document.querySelectorAll('.dynasty-app button, .dynasty-app a.button')) {
    if (!visible(b) || b.disabled) continue;
    const s = getComputedStyle(b);
    const fill = parse(s.backgroundColor);
    const parent = behind(b.parentElement);
    const filled = fill && fill[3] > 0.05;
    const bw = parseFloat(s.borderTopWidth) || 0, bc = parse(s.borderTopColor);
    const shadow = s.boxShadow !== 'none';
    if (!filled && !(bw && bc && bc[3] > 0.2) ) continue; // text-style controls are checked as text
    const fillR = filled ? Math.min(...parent.map((p) => ratio(over(fill, p), p))) : 1;
    const edgeR = bw && bc ? Math.min(...parent.map((p) => ratio(over(bc, p), p))) : 1;
    if (!shadow && Math.max(fillR, edgeR) < 1.3) out.push(`button ${fillR.toFixed(2)}/${edgeR.toFixed(2)} "${label(b)}" ${path(b)}`);
  }
  return out;
}

const fn = AUDIT.toString();
const school = process.argv[2] || 'Maryland',
  url = process.env.URL || 'http://127.0.0.1:5173/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(url, { waitUntil: 'networkidle', timeout: 120000 });
  const found = new Map();
  const check = async (where) => {
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      await p.mouse.move(0, 0);
      await p.waitForTimeout(400);
      const r = await p.evaluate(`(${fn})()`);
      for (const x of r) if (!found.has(x)) found.set(x, `${where}/${scheme}`);
    }
    await p.emulateMedia({ colorScheme: 'light' });
  };
  await check('menu');
  await p.getByText('Dynasty', { exact: true }).first().click();
  await p.getByText('Athletic Director').first().click();
  await p.waitForTimeout(3000);
  await check('setup');
  await p.getByRole('button', { name: /Pick your school/i }).last().click();
  await p.waitForTimeout(1200);
  await p.locator('button', { hasText: school }).first().click();
  await check('school');
  await p.getByRole('button', { name: /Review/ }).last().click();
  await p.waitForTimeout(1200);
  await p.getByRole('button', { name: /Start Dynasty/i }).click();
  await p.waitForSelector('.game-sidebar nav', { timeout: 120000 });
  await p.waitForTimeout(2000);
  await check('welcome');
  await p.locator('button.primary', { hasText: /go/i }).first().click({ timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const nav = async (l) => { await p.locator('.game-sidebar nav button', { hasText: l }).first().click(); await p.waitForTimeout(1500); };
  const tabs = async (pre) => {
    const n = await p.locator('.page-frame-bar .tabs.level-1 [role=tab]').count();
    for (let i = 0; i < n; i++) {
      const t = p.locator('.page-frame-bar .tabs.level-1 [role=tab]').nth(i);
      const name = (await t.innerText()).trim();
      await t.click(); await p.waitForTimeout(1200);
      await check(pre + ':' + name);
    }
  };
  await check('home');
  for (const l of ['Calendar', 'Team', 'Recruiting', 'School', 'World']) { await nav(l); await check(l); await tabs(l); }
  console.log(`${school}: ${found.size} problems`);
  process.exitCode = found.size ? 1 : 0;
  for (const [k, v] of found) console.log(v, '|', k);
  await b.close();
})();
