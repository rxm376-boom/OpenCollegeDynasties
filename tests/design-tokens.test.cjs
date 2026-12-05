const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');

const root = path.join(__dirname, '../components/dynasty');
// The broadcast keeps a fixed TV look in both themes, so its stylesheets may use raw colors.
const exempt = new Set(['styles/tokens.css']);

function stylesheets(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return stylesheets(full);
    return entry.name.endsWith('.css') ? [path.relative(root, full)] : [];
  });
}

test('game stylesheets take every color from tokens.css', () => {
  const problems = [];
  for (const file of stylesheets(root)) {
    if (exempt.has(file)) continue;
    fs.readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (line.includes('token-exempt')) return;
        if (/#[0-9a-f]{3,8}\b|--tone-|rgba?\(|hsla?\(/i.test(line))
          problems.push(`${file}:${i + 1}: ${line.trim()}`);
      });
  }
  assert.deepEqual(problems, [], 'Use a token from styles/tokens.css instead of a raw color');
});

test('every token used in game stylesheets is defined', () => {
  const css = stylesheets(root).map((file) => fs.readFileSync(path.join(root, file), 'utf8'));
  const defined = new Set(css.join('\n').match(/--[a-z0-9-]+(?=\s*:)/g));
  const used = new Set(
    css
      .join('\n')
      .match(/var\(--[a-z0-9-]+/g)
      .map((v) => v.slice(4)),
  );
  // Set per element from school colors in components (and CountUp's start and end values, and
  // the shot meter's release window).
  const inline =
    /^--(team|school|conference|accent|primary|secondary|bar|pct|picker|tiles|matchup|count|release|w|h|x|y)/;
  const missing = [...used].filter((name) => !defined.has(name) && !inline.test(name));
  assert.deepEqual(missing, []);
});

// Every declaration in the game stylesheets, comments removed, with its line number. Values that
// run over several lines are joined.
function declarations(file) {
  const css = fs
    .readFileSync(path.join(root, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const found = [];
  for (const m of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const bodyAt = m.index + m[0].indexOf('{') + 1;
    for (const d of m[2].matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)) {
      const at = bodyAt + d.index;
      found.push({
        selector: m[1].trim().replace(/\s+/g, ' '),
        prop: d[1],
        value: d[2].trim().replace(/\s+/g, ' '),
        body: m[2],
        where: `${file}:${css.slice(0, at).split('\n').length}`,
      });
    }
  }
  return found;
}
const sized = stylesheets(root).filter((f) => !exempt.has(f));

test('type sizes, spacing and corner rounding come from tokens.css', () => {
  // Raw px or rem sizes make every screen a little different. Responsive heroes may use clamp();
  // spacing past --space-14 is a layout clearance (sidebar width, docked bars), not a gap.
  const problems = [];
  for (const file of sized)
    for (const d of declarations(file)) {
      const v = d.value.replace(/!important/, '').trim();
      const raw = (re) => (v.match(re) || []).map((x) => parseFloat(x));
      if (d.prop === 'font-size' || d.prop === 'font') {
        if (!/clamp\(/.test(v) && raw(/\d*\.?\d+(px|rem)\b/g).length)
          problems.push(`${d.where}: ${d.prop}: ${v} (use --text-*)`);
      } else if (/^(padding|margin|gap|row-gap|column-gap)(-[a-z]+)*$/.test(d.prop)) {
        if (raw(/\d*\.?\d+(px|rem)\b/g).some((n) => n > 1 && n <= 56))
          problems.push(`${d.where}: ${d.prop}: ${v} (use --space-*)`);
      } else if (/^border(-[a-z]+)*-radius$/.test(d.prop)) {
        if (raw(/\d*\.?\d+px\b/g).some((n) => n > 0))
          problems.push(`${d.where}: ${d.prop}: ${v} (use --radius-*)`);
      }
    }
  assert.deepEqual(problems, [], 'Take the size from styles/tokens.css');
});

test('no text is smaller than the game floor', () => {
  // A game, not a website: the smallest text is --text-small, 18px on desktop and 16px on phones
  // (DESIGN_SYSTEM.md, Type). Every --text-* token sits at or above it, a responsive size starts
  // at it, a fraction of the parent's size is held up to it, and no stylesheet (the broadcast's
  // included) sets a smaller fixed size.
  const tokens = fs.readFileSync(path.join(root, 'styles/tokens.css'), 'utf8');
  const phone = tokens.slice(tokens.indexOf('@media (max-width: 600px)'));
  const desk = tokens.slice(0, tokens.indexOf('@media'));
  const problems = [];
  for (const [part, floor] of [
    [desk, 18],
    [phone.slice(0, phone.indexOf('}')), 16],
  ])
    for (const m of part.matchAll(/--text-[a-z-]+:\s*(\d+(?:\.\d+)?)px/g))
      if (+m[1] < floor) problems.push(`tokens.css: ${m[0]} (floor ${floor}px)`);
  const px = (v) => [...v.matchAll(/(\d*\.?\d+)px/g)].map((x) => +x[1]);
  for (const file of stylesheets(root).filter((f) => f !== 'styles/tokens.css')) {
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const d of css.matchAll(/(?:^|[;{\s])(font-size|font)\s*:\s*([^;}]+)/g)) {
      const v = d[2].trim(),
        where = `${file}: ${d[1]}: ${v}`;
      const clamp = v.match(/clamp\(\s*([^,]+),/);
      if (clamp) {
        if (!/var\(--text-/.test(clamp[1]) && px(clamp[1]).some((n) => n < 18))
          problems.push(where + ' (start clamp() at var(--text-small))');
      } else if (/(^|[\s(])0?\.\d+em\b/.test(v) && !/max\(\s*var\(--text-small\)/.test(v))
        problems.push(where + ' (hold it up with max(var(--text-small), …))');
      else if (px(v.split('/')[0]).some((n) => n < 18)) problems.push(where + ' (use --text-*)');
    }
  }
  assert.deepEqual(problems, [], 'Text never goes under the game floor');
});

test('cards and rows use the system surfaces and lines', () => {
  // Anything drawn as a card (a solid border, rounded corners and a fill) sits on one of the
  // system's surfaces with one of its lines, so a new card can't invent its own look.
  const SURFACE =
    /^(var\(--(surface[a-z-]*|bg|school-[a-z-]+|sport-[a-z-]+)\)|transparent|none|inherit)$/;
  const LINE =
    /var\(--(border|border-control|surface[a-z-]*|focus|positive|negative|warning|school-[a-z-]+|glass-line)\)|transparent|^0$|^none$/;
  const problems = [];
  for (const file of sized) {
    const rules = new Map();
    for (const d of declarations(file)) {
      const key = d.selector + '{' + d.body;
      if (!rules.has(key)) rules.set(key, []);
      rules.get(key).push(d);
    }
    for (const decls of rules.values()) {
      const get = (p) => decls.find((d) => d.prop === p);
      const bg = get('background') ?? get('background-color'),
        border = get('border'),
        radius = decls.find((d) => /radius/.test(d.prop));
      if (!bg || !border || !radius || !/solid/.test(border.value)) continue;
      const fill = bg.value.replace(/\s*!important/, '');
      // gradients and color mixes are drawn art (rings, glass, school plates)
      if (/gradient|color-mix/.test(fill)) continue;
      if (!SURFACE.test(fill)) problems.push(`${bg.where}: ${bg.selector} fills with ${fill}`);
      if (!LINE.test(border.value))
        problems.push(`${border.where}: ${border.selector} draws its edge in ${border.value}`);
    }
  }
  assert.deepEqual(problems, [], 'Use a --surface-* fill and a --border edge');
});

test('layouts change only at the system widths', () => {
  // DESIGN_SYSTEM.md, Breakpoints: a layout changes at 600px (phone type), 760px (the phone shell),
  // 1100px (side-by-side panels stack) and 1500px (the wide desktop), and nowhere else. Big moments scale up in their own
  // tiers in showcase.css, which pair a width with a height.
  const SYSTEM = new Set([600, 760, 761, 1100, 1101, 1500]);
  const found = {};
  for (const file of stylesheets(root)) {
    const css = fs.readFileSync(path.join(root, file), 'utf8');
    for (const query of css.matchAll(/@media[^{]*/g)) {
      if (file === 'styles/showcase.css' && query[0].includes('min-height')) continue;
      for (const width of query[0].matchAll(/(?:min|max)-width:\s*(\d+)px/g))
        if (!SYSTEM.has(+width[1])) (found[file] ??= []).push(+width[1]);
    }
  }
  for (const widths of Object.values(found)) widths.sort((a, b) => a - b);
  assert.deepEqual(found, {}, 'Use 600px, 760px, 1100px or 1500px for a layout change');
});

test('motion, layers and lift come from tokens.css outside the choreographed moments', () => {
  // DESIGN_SYSTEM.md, Motion and Depth and layers: a screen never writes a raw duration, a raw
  // stacking number or its own drop shadow. Big moments and the title screen choreograph their
  // own sequences in their own stylesheets.
  const CHOREOGRAPHED = new Set([
    'styles/showcase.css',
    'styles/champion-banner.css',
    'styles/game-skin.css',
  ]);
  const problems = [];
  for (const file of stylesheets(root)) {
    // tokens.css defines the values; the broadcast keeps its own fixed TV look
    if (exempt.has(file)) continue;
    const css = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    for (const m of css.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)) {
      const [, prop, value] = m,
        where = `${file}:${css.slice(0, m.index).split('\n').length}`;
      if (/^z-index$/.test(prop) && /^\d{2,}$/.test(value.trim()))
        problems.push(`${where}: z-index ${value.trim()} (use a --layer-* token)`);
      if (CHOREOGRAPHED.has(file)) continue;
      if (/^(transition|animation)/.test(prop) && /(^|[\s,(])\d*\.?\d+m?s\b/.test(value))
        problems.push(`${where}: ${prop} ${value.trim()} (use a --motion-* token)`);
      // a drop shadow has blur and no "inset"; rings and edge marks (no blur) are drawing
      if (prop === 'box-shadow')
        for (const layer of value.split(/,(?![^(]*\))/)) {
          const lengths = layer.match(/(?<![\w.-])-?\d*\.?\d+(px)?(?![\w%.])/g) || [];
          if (
            !/inset|var\(--(elev|shadow)-/.test(layer) &&
            lengths.length >= 3 &&
            parseFloat(lengths[2])
          )
            if (file !== 'styles/depth.css')
              problems.push(`${where}: a drop shadow of its own (use an --elev-* token)`);
        }
    }
  }
  assert.deepEqual(problems, [], 'Take the value from tokens.css');
});
