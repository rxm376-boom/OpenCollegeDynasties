const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');

// Layout rules that only a browser can check: the game's real stylesheets laid out at phone,
// desktop and wide sizes with both device color preferences. Each case builds the markup its component renders.
const dir = path.join(__dirname, '../components/dynasty');
function sharedStylesheets() {
  const main = fs.readFileSync(path.join(dir, 'dynasty.css'), 'utf8');
  return [...main.matchAll(/@import '\.\/([^']+)';/g)].map((m) => m[1]);
}
function styles() {
  const files = sharedStylesheets();
  // component stylesheets imported by the screens these cases come from
  for (const f of ['theme.css', 'styles/home-hub.css', 'styles/hoops.css'])
    if (!files.includes(f)) files.push(f);
  // and every stylesheet a screen imports itself
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.tsx')))
    for (const m of fs
      .readFileSync(path.join(dir, f), 'utf8')
      .matchAll(/import '\.\/([^']+\.css)';/g))
      if (!files.includes(m[1])) files.push(m[1]);
  return files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
}
const SIZES = [
  [390, 844],
  [1440, 900],
  [1920, 1080],
];

// fit-rows.ts, the code GraphicList runs, as a page script defining fitRows
function fitRowsScript() {
  const ts = require('typescript');
  const src = fs.readFileSync(path.join(__dirname, '../components/dynasty/fit-rows.ts'), 'utf8');
  return ts
    .transpileModule(src, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    })
    .outputText.replace(/^export /m, '');
}

async function withPage(body, fn, options = {}) {
  const { chromium } = require('playwright'),
    browser = await chromium.launch();
  try {
    for (const scheme of ['light', 'dark'])
      for (const [width, height] of SIZES) {
        const page = await browser.newPage({ ...options, viewport: { width, height } });
        await page.emulateMedia({ colorScheme: scheme });
        await page.setContent(
          `<!doctype html><html><head><style>${styles()}</style></head>` +
            `<body><div class="dynasty-app is-themed"><main style="padding:24px">${body}</main></div></body></html>`,
        );
        await fn(page, `${width}px ${scheme}`);
        await page.close();
      }
  } finally {
    await browser.close();
  }
}

test('menu covers remain visible and inside the viewport when another route loads the shared skin', async () => {
  const covers = ['quick', 'dynasty'];
  const tiles = covers
    .map((name) => `<button class="main-menu-item menu-tile" data-cover="${name}">${name}</button>`)
    .join('');
  await withPage(
    `<div class="dynasty-app console-menu"><div class="menu-stage"><div class="menu-tools"><button class="icon-btn menu-settings" aria-label="Settings"></button><a class="button menu-sign-in" href="/signin">Sign In</a></div><nav class="main-menu" data-page="main">${tiles}</nav></div></div>`,
    async (page, at) => {
      // Production can append the Leagues route's shared stylesheet after the app chunk.
      const shared = sharedStylesheets().map((file) =>
        fs.readFileSync(path.join(dir, file), 'utf8'),
      );
      await page.addStyleTag({ content: shared.join('\n') });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      for (const name of covers) {
        const tile = page.locator(`[data-cover="${name}"]`);
        const style = await tile.evaluate((el) => {
          const css = getComputedStyle(el),
            box = el.getBoundingClientRect();
          return {
            image: getComputedStyle(el, '::before').backgroundImage,
            border: css.borderColor,
            fits: box.left >= 0 && box.right <= innerWidth,
          };
        });
        const art = name === 'quick' ? 'quick-sports' : 'dynasty-career';
        assert.ok(style.image.includes(`/menu/${art}.webp`), `${at} ${name} cover`);
        assert.equal(style.border, 'rgb(255, 255, 255)', `${at} ${name} border`);
        assert.ok(style.fits, `${at} ${name} clipped`);
      }
      const rightEdge = (el) => el.getBoundingClientRect().right;
      const lastTile = await page.locator('[data-cover="dynasty"]').evaluate(rightEdge);
      const signIn = await page.locator('.menu-sign-in').evaluate(rightEdge);
      assert.ok(Math.abs(lastTile - signIn) < 1, `${at} Sign In and last tile right edges`);
    },
  );
});

test('Quick Play school cards keep their ratings inside each touch target', async () => {
  const dials = ['OVR', 'OFF', 'DEF']
    .map((label) => `<span class="rating-dial"><b>77</b><small>${label}</small></span>`)
    .join('');
  const card = `<button><img width="56" height="56" alt=""><span>Durham<small>Atlantic Seaboard Conference</small></span><span class="rating-dials">${dials}</span></button>`;
  await withPage(
    `<div class="console-match"><div class="overlay-backdrop"><div class="overlay-panel is-sheet"><div class="overlay-content"><div class="school-picker" data-card-sport="mbb">${card.repeat(120)}</div></div></div></div></div>`,
    async (page, at) => {
      const dimensions = await page.locator('.school-picker').evaluate((picker) => {
        const card = picker.querySelector('button');
        return {
          columns: getComputedStyle(picker).gridTemplateColumns.split(' ').length,
          scrolls: picker.scrollHeight > picker.clientHeight,
          ratingsFit:
            card.querySelector('.rating-dials').getBoundingClientRect().bottom <=
            card.getBoundingClientRect().bottom,
        };
      });
      assert.equal(dimensions.columns, page.viewportSize().width <= 760 ? 1 : 3, at);
      assert.ok(dimensions.scrolls && dimensions.ratingsFit, at);
    },
    { hasTouch: true },
  );
});

test('the main menu and every bottom-sheet menu share the same slanted tiles', async () => {
  const button = (cover) =>
    `<button class="main-menu-item menu-tile" ${cover ? `data-cover="${cover}"` : ''}><b class="menu-tile-title">${cover || 'Saved Dynasty'}</b></button>`;
  const grid = (page, tiles) =>
    `<nav class="main-menu" data-page="${page}">${tiles.map(button).join('')}</nav>`;
  const sections = [
    grid('quick', ['football', 'basketball']),
    grid('dynasty', ['director', 'commissioner', 'leagues']) + grid('saves', [null]),
    grid('settings', ['universes', 'friends', 'sound']),
  ];
  await withPage(
    `<div class="dynasty-app console-menu" style="width:100vw;margin-left:calc((100% - 100vw)/2)">
      <div class="menu-stage"><div class="console-title"></div>
        ${grid('main', ['quick', 'dynasty'])}
      </div>
      ${sections
        .map(
          (section) => `<div class="overlay-backdrop" style="display:none">
        <div class="overlay-panel is-sheet console-menu-overlay console-submenu" data-theme="dark" role="dialog">
          <header class="overlay-head"><h2>Menu</h2><button class="screen-back">Back</button></header>
          <div class="overlay-content">${section}</div>
        </div>
      </div>`,
        )
        .join('')}
    </div>`,
    async (page, at) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const mainGrid = page.locator('nav[data-page="main"]');
      const before = await mainGrid.boundingBox();
      const measure = (tiles) =>
        tiles.map((tile) => {
          const { left, right, width, height } = tile.getBoundingClientRect();
          const css = getComputedStyle(tile);
          return {
            width,
            height,
            angle: new DOMMatrix(css.transform).c,
            border: css.border,
            centered: css.textAlign === 'center',
            fits: left >= 0 && right <= innerWidth,
            size: tile.offsetWidth,
            x: tile.offsetLeft,
          };
        });
      const main = await mainGrid.locator('.menu-tile').evaluateAll(measure);
      assert.ok(main[0].angle < 0 && main[0].centered && main[0].fits, at);
      for (const backdrop of await page.locator('.overlay-backdrop').all()) {
        await backdrop.evaluate((el) => (el.style.display = ''));
        const panel = backdrop.getByRole('dialog');
        assert.equal(await backdrop.evaluate((el) => getComputedStyle(el).position), 'fixed', at);
        const docked = await panel.evaluate((el) => {
          const { left, top, right, bottom } = el.getBoundingClientRect();
          return left === 0 && top >= 0 && right === innerWidth && bottom === innerHeight;
        });
        assert.ok(docked, at);
        const tiles = await panel.locator('.menu-tile').evaluateAll(measure);
        const quick = await panel.locator('[data-page="quick"]').count();
        if (quick) {
          assert.ok(
            Math.abs(tiles[0].width - main[0].width) <= 1,
            `${at} ${tiles[0].width} vs ${main[0].width}`,
          );
          assert.ok(tiles[1].x >= tiles[0].x + tiles[0].size, at);
        }
        for (const tile of tiles) {
          assert.equal(tile.height, main[0].height, at);
          assert.equal(tile.angle, main[0].angle, at);
          assert.equal(tile.border, main[0].border, at);
          assert.ok(tile.fits && tile.centered, at);
        }
        await backdrop.evaluate((el) => (el.style.display = 'none'));
      }
      assert.deepEqual(await mainGrid.boundingBox(), before, at);
    },
  );
});

// the markup Readout and ReadoutRow render (ui.tsx):
// div.readout-box > dl.readout > div > dt (label) + dd (value, optional note)
const readoutRow = (label, value, note = '') =>
  `<div><dt>${label}</dt><dd>${value}${note ? `<small>${note}</small>` : ''}</dd></div>`;
const readout = (rows, width = '') =>
  `<div${width ? ` style="width:${width}"` : ''}><div class="readout-box"><dl class="readout">` +
  rows.map((r) => readoutRow(...r)).join('') +
  '</dl></div></div>';
const READOUT_ROWS = [
  ['Overall', '4–8'],
  ['Conference', '2–6'],
  ['Offensive familiarity', '93%', 'Air raid'],
  ['NIL left for next season', '$1.2M'],
  ['Bowl record', '2–1'],
];
/** Where each row of the first readout on the page sits. */
const readoutRows = (page) =>
  page.$$eval('.readout > div', (divs) =>
    divs.map((d) => {
      const dt = d.querySelector('dt'),
        r = document.createRange();
      r.selectNodeContents(dt);
      // a label that wraps fills its column, so measure the column edge then
      const label =
          r.getClientRects().length > 1 ? dt.getBoundingClientRect() : r.getBoundingClientRect(),
        dd = d.querySelector('dd'),
        v = document.createRange();
      v.selectNodeContents(dd.firstChild);
      const value = v.getBoundingClientRect(),
        note = dd.querySelector('small')?.getBoundingClientRect(),
        box = d.getBoundingClientRect();
      return {
        label: dt.textContent,
        top: Math.round(box.top),
        rowLeft: Math.round(box.left),
        right: label.right,
        left: value.left,
        valueBottom: value.bottom,
        noteTop: note ? note.top : null,
        noteLeft: note ? note.left : null,
      };
    }),
  );
/** Each column of pairs lines its values up right after its own longest label. */
function columnProblems(rows, at, problems) {
  const columns = new Map();
  for (const r of rows)
    (columns.get(r.rowLeft) ?? columns.set(r.rowLeft, []).get(r.rowLeft)).push(r);
  for (const col of columns.values()) {
    const lefts = col.map((r) => r.left),
      longest = Math.max(...col.map((r) => r.right));
    if (Math.max(...lefts) - Math.min(...lefts) > 1)
      problems.push(`${at}: values start at ${lefts.map(Math.round).join(', ')}px`);
    if (Math.min(...lefts) - longest > 40)
      problems.push(
        `${at}: values sit ${Math.round(Math.min(...lefts) - longest)}px past the longest label`,
      );
  }
  for (const r of rows)
    if (r.noteTop !== null && (r.noteTop < r.valueBottom - 2 || Math.abs(r.noteLeft - r.left) > 1))
      problems.push(`${at}: the note for "${r.label}" is not under its value`);
}

test('a readout lines its values up in one column, right after the longest label', async () => {
  const ui = fs.readFileSync(path.join(dir, 'ui.tsx'), 'utf8');
  assert.match(ui, /<div className="readout-box">\s*<dl className="readout">/);
  assert.match(
    ui,
    /<dt>\{label\}<\/dt>\s*<dd>\s*\{value\}\s*\{note && <small>\{note\}<\/small>\}\s*<\/dd>/,
  );
  const problems = [];
  // a narrow box (a phone, a sheet, a side panel): one pair a row
  await withPage(readout(READOUT_ROWS, '420px'), async (page, at) => {
    const rows = await readoutRows(page);
    if (new Set(rows.map((r) => r.top)).size !== rows.length)
      problems.push(`${at}: a narrow readout put two facts on one line`);
    columnProblems(rows, at, problems);
  });
  assert.deepEqual(problems, [], 'Line readout values up in one column beside the labels');
});

test('a short fact never takes a whole row: a wide readout pairs its facts up', async () => {
  // Every Readout is the one component, so this holds on every screen of both sports.
  const problems = [];
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.tsx'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    if (/<Readout\b[^>]*\bwide\b/.test(src))
      problems.push(`${f}: Readout pairs its facts by itself; there is no wide switch`);
    if (f !== 'ui.tsx' && /<dl\b[^>]*className=["'{][^>]*readout/.test(src))
      problems.push(`${f}: a hand-built readout; use Readout`);
  }
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.css')))
    if (
      f !== path.join('styles', 'depth.css') &&
      /\.readout\b[^{,]*\{[^}]*grid-template-columns/.test(
        fs.readFileSync(path.join(dir, f), 'utf8'),
      )
    )
      problems.push(`${f}: restacks a readout one fact a row; only depth.css lays readouts out`);
  await withPage(readout(READOUT_ROWS), async (page, at) => {
    const rows = await readoutRows(page),
      width = await page.$eval('.readout-box', (b) => b.getBoundingClientRect().width);
    if (width < 600) return; // a phone keeps one pair a row
    // in a wide box no fact stands alone on its line, except the last of an odd count
    const lines = new Map();
    for (const r of rows) lines.set(r.top, (lines.get(r.top) || 0) + 1);
    const alone = [...lines.values()].filter((n) => n === 1).length;
    if (alone > rows.length % 2)
      problems.push(`${at}: ${alone} facts take a whole ${width}px row each`);
    columnProblems(rows, at, problems);
  });
  assert.deepEqual(problems, [], 'Wide readouts pair their facts up');
});

test('the Home matchup fills its stage at every size, in both sports', async () => {
  // both sports' Home stage draws this week's game with the one MatchupHero (home-hub.tsx)
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  assert.match(read('home-hub.tsx'), /<div className="matchup-large">/);
  assert.match(read('home-page.tsx'), /<MatchupHero\b/);
  const hoops = read('hoops/pages.tsx');
  assert.match(hoops, /'feature-panel hoops-feature ' \+/);
  assert.match(hoops, /<MatchupHero\b/);
  const side = (n) =>
      `<button><img class="school-logo" width="76" height="76" style="background:#888"><b>${n}</b><small>No. 4</small></button>`,
    matchup = `<div class="matchup-large">${side('Maryland')}<span class="versus">VS</span>${side('Iowa')}</div>`,
    body =
      `<section class="feature-panel" data-sport="football"><div class="section-label">WEEK 5 <span>SAT</span></div>${matchup}</section>` +
      `<section class="feature-panel hoops-feature mbb" data-sport="basketball"><div class="section-label">GAMES <span>WEEK OF FEB 1</span></div>${matchup}</section>`;
  const problems = [];
  await withPage(body, async (page, at) => {
    const fills = await page.$$eval('.feature-panel', (panels) =>
      panels.map((panel) => {
        const p = panel.getBoundingClientRect(),
          label = panel.querySelector('.section-label').getBoundingClientRect(),
          parts = [...panel.querySelectorAll('.matchup-large img, .matchup-large b, .versus')]
            .map((e) => e.getBoundingClientRect())
            .filter((r) => r.width && r.height),
          style = getComputedStyle(panel),
          innerH = p.bottom - parseFloat(style.paddingBottom) - label.bottom;
        return [
          panel.dataset.sport,
          (Math.max(...parts.map((r) => r.bottom)) - Math.min(...parts.map((r) => r.top))) / innerH,
        ];
      }),
    );
    for (const [sport, fill] of fills)
      if (fill < 0.55)
        problems.push(`${at} ${sport}: the matchup uses ${Math.round(fill * 100)}% of the height`);
  });
  assert.deepEqual(problems, [], 'Scale the matchup to fill the card');
});

test('the Home stage names the day of the game it shows, in both sports', () => {
  // the label above the matchup is the shown game's own date, never this week's: between game
  // weeks the stage shows the next game, which can be weeks ahead
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  assert.match(read('home-page.tsx'), /CAL\.gameDate\(w\.year, next\)/);
  const hoops = read('hoops/pages.tsx'),
    label = hoops.slice(hoops.indexOf('<div className="section-label">'));
  assert.match(
    label.slice(0, label.indexOf('</div>')),
    /stageGame\s*\?[^:]*CAL\.entryDate\(\{ at: CAL\.abs\(s\.year, stageGame\.g\.wk\), day: stageGame\.g\.d \}\)/,
  );
});

test('every Back button sits in the same spot: the left edge of the screen, on its first row', async () => {
  // every screen that has a Back button wraps it in one of these (design-components checks that
  // Back comes first and the PageFrame next); each must keep Back at the left, the frame's edge
  const wrappers = new Set(['']);
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(
      /<[a-z]+ className="([^"]+)">\s*(?:\{[^{}]*\(\s*<>\s*)?<BackButton\b/g,
    ))
      wrappers.add(m[1]);
  }
  assert.ok(
    wrappers.has('quick-heading') && wrappers.has('offline-setup-head'),
    [...wrappers].join(', '),
  );
  const body = [...wrappers]
    .map(
      (c) =>
        `<div class="${c}" data-wrap="${c || 'none'}"><button type="button" class="screen-back">` +
        `<svg width="20" height="20"></svg>Back</button><header class="page-title"><div class="page-frame-id">` +
        `<h1>Title</h1></div></header><section class="panel">Card</section></div>`,
    )
    .join('');
  const problems = [];
  await withPage(body, async (page, at) => {
    const spots = await page.$$eval('[data-wrap]', (wraps) =>
      wraps.map((w) => {
        const box = w.getBoundingClientRect(),
          back = w.querySelector('.screen-back').getBoundingClientRect(),
          frame = w.querySelector('.page-title').getBoundingClientRect(),
          s = getComputedStyle(w);
        return {
          wrap: w.dataset.wrap,
          left: back.left - (box.left + parseFloat(s.paddingLeft)),
          top: back.top - (box.top + parseFloat(s.paddingTop)),
          frameLeft: frame.left - (box.left + parseFloat(s.paddingLeft)),
          above: back.bottom <= frame.top + 1,
          width: back.width,
        };
      }),
    );
    for (const p of spots) {
      if (Math.abs(p.left - p.frameLeft) > 8 || p.left > 8)
        problems.push(`${at} ${p.wrap}: Back sits ${Math.round(p.left)}px in from the left edge`);
      if (p.top > 8 || !p.above) problems.push(`${at} ${p.wrap}: Back is not the first row`);
      if (p.width > 160) problems.push(`${at} ${p.wrap}: Back stretches ${Math.round(p.width)}px`);
    }
    const lefts = new Set(spots.map((p) => Math.round(p.left)));
    if (lefts.size > 1) problems.push(`${at}: Back sits at ${[...lefts].join(', ')}px`);
  });
  assert.deepEqual(problems, [], 'Keep every Back button in the one spot');
});

test("a fact table is never plain: every readout wears the tables' game look", async () => {
  // the maintainer (Nov 7): plain fact tables have no depth or hierarchy. A Readout is the game table turned
  // on its side: a raised plate, each label in a sunken cell (never a black fill) with the
  // school's color on its edge, each value big in the display face on the raised side.
  const problems = [];
  await withPage(
    `<section class="section-card">${readout(READOUT_ROWS)}</section>`,
    async (page, at) => {
      const s = await page.evaluate(() => {
        const dl = document.querySelector('.readout'),
          dt = dl.querySelector('dt'),
          dd = dl.querySelector('dd'),
          css = (el) => getComputedStyle(el);
        return {
          shadow: css(dl).boxShadow,
          radius: parseFloat(css(dl).borderTopLeftRadius),
          labelFill: css(dt).backgroundColor,
          valueFill: css(dd).backgroundColor,
          card: css(document.querySelector('.section-card')).backgroundColor,
          labelEdge: css(dt).boxShadow,
          label: css(dt).textTransform,
          value: css(dd).fontFamily,
          valueSize: parseFloat(css(dd).fontSize),
          labelSize: parseFloat(css(dt).fontSize),
          valueFills: [...dl.querySelectorAll('dd')].map((x) => css(x).backgroundColor),
          labelFills: [...dl.querySelectorAll('dt')].map((x) => css(x).backgroundColor),
        };
      });
      // every value sits on the same surface, never a label's shading (no striped values)
      if (new Set(s.valueFills).size > 1 || s.valueFills.some((v) => s.labelFills.includes(v)))
        problems.push(`${at}: a value takes a different or label-like shading`);
      if (!s.shadow || s.shadow === 'none' || /^inset/.test(s.shadow))
        problems.push(`${at}: the fact table isn't raised off its card`);
      if (!(s.radius > 0)) problems.push(`${at}: the fact table has square corners`);
      if (
        /rgba\(0, 0, 0, 0\)|transparent/.test(s.labelFill) ||
        s.labelFill === s.card ||
        s.labelFill === s.valueFill
      )
        problems.push(`${at}: labels don't sit in their own sunken cells`);
      if (!/inset -3px 0px 0px|-3px 0px 0px 0px inset/.test(s.labelEdge))
        problems.push(`${at}: the label cells have no school-color edge`);
      if (s.label !== 'uppercase') problems.push(`${at}: labels are not uppercase`);
      if (!/Saira/.test(s.value)) problems.push(`${at}: values are not in the display face`);
      if (!(s.valueSize > s.labelSize)) problems.push(`${at}: values are no bigger than labels`);
    },
  );
  assert.deepEqual(problems, [], "Keep the Readout in the tables' game look (styles/depth.css)");
});

test('a row of fields stands one height: every box in a field row or filter bar matches', async () => {
  // The markup Field renders (ui.tsx): label.field (or div.field for a group) > label text and
  // its control; a SchoolField is button.school-field; a Stepper is span.stepper.
  const row =
    '<div class="field-row">' +
    '<div class="field"><span>School</span><button type="button" class="school-field"><span>Chestnut Hill</span></button></div>' +
    '<div class="field"><span>Locked Opponent</span><button type="button" class="school-field"><span>Opponent…</span></button></div>' +
    '<label class="field">Week<select class="select"><option>Any week</option></select></label>' +
    '<label class="field">Conference Games Per School<input type="number" value="8"></label>' +
    '<label class="field">Name<input value="West"></label>' +
    '<button type="button">Lock</button>' +
    '</div>' +
    '<div class="filter-bar">' +
    '<div class="search-control"><svg width="17" height="17"></svg><input placeholder="Search players…"></div>' +
    '<select class="select"><option>All positions</option></select>' +
    '<button type="button" class="school-field"><span>All schools</span></button>' +
    '</div>';
  const problems = [];
  await withPage(row, async (page, at) => {
    for (const [bar, controls] of [
      ['.field-row', '.field > :is(select, input, .school-field, .stepper)'],
      ['.filter-bar', ':scope > :is(select, .school-field, .search-control)'],
    ]) {
      const boxes = await page.$eval(
        bar,
        (el, sel) =>
          [...el.querySelectorAll(sel)].map((c) => {
            const r = c.getBoundingClientRect(),
              label = c.closest('.field')?.firstChild;
            let labelTop = null;
            if (label) {
              const range = document.createRange();
              range.selectNodeContents(label);
              labelTop = Math.round(range.getBoundingClientRect().top);
            }
            const field = c.closest('.field') || c;
            return {
              name: c.className || c.tagName.toLowerCase(),
              row: Math.round(field.getBoundingClientRect().top),
              top: Math.round(r.top),
              height: Math.round(r.height),
              labelTop,
            };
          }),
        controls,
      );
      const heights = new Set(boxes.map((b) => b.height));
      if (heights.size > 1)
        problems.push(
          `${at} ${bar}: boxes are ${boxes.map((b) => b.name + ' ' + b.height + 'px').join(', ')}`,
        );
      // fields on one line put their boxes level, even when one label wraps to two lines
      const lines = new Map();
      for (const b of boxes) (lines.get(b.row) ?? lines.set(b.row, []).get(b.row)).push(b);
      for (const line of lines.values()) {
        const tops = new Set(line.map((b) => b.top));
        if (tops.size > 1)
          problems.push(
            `${at} ${bar}: boxes on one line sit at ${line.map((b) => b.name + ' ' + b.top + 'px').join(', ')}`,
          );
      }
    }
  });
  assert.deepEqual(problems, [], 'Every box in a row of fields stands the same height');
});

// the markup RowAction renders (dense-table.tsx): the full label, and a mark for phones
const rowAction = (label, mark, primary) =>
  `<button class="small${primary ? ' primary' : ''}" aria-label="${label}">` +
  `<span class="row-action-full">${label}</span>` +
  `<span class="row-action-mark" aria-hidden="true">${mark}</span></button>`;
const grade = (l) => `<span class="rating rating-${l[0].toLowerCase()}">${l}</span>`;
const ACTION_TABLES = {
  // StaffPicks (staff-picks.tsx)
  'Staff Picks': {
    head: [
      'Player',
      ['Pos', 'col-wide'],
      ['Stars', 'num col-wide'],
      ['Rating', 'num col-wide'],
      ['Offer', 'num'],
    ],
    row: (i) => [
      ['Hayden Hoffman-Washington' + i],
      ['CB', 'col-wide'],
      ['★★★', 'recruit-stars col-wide'],
      [grade('A-'), 'num col-wide'],
      ['$205,000', 'num'],
      [rowAction('Approve', '✓', true) + rowAction('Decline', '✕'), 'row-actions'],
    ],
  },
  // ContractsBoard (contracts-board.tsx)
  'Expiring Contracts': {
    head: [
      'Player',
      ['Pos', 'col-wide'],
      ['Class', 'col-wide'],
      ['Ability', 'num'],
      ['Contract', 'num col-wide'],
      ['Status', 'col-wide'],
    ],
    row: (i) => [
      ['<span class="portrait-cell"><span>Austin Hernandez-Castellanos' + i + '</span></span>'],
      ['OL', 'col-wide'],
      ['Jr', 'col-wide'],
      [grade('B+'), 'num'],
      ['$413K/yr · 1 yr', 'num col-wide'],
      ['Staff Suggests', 'col-wide'],
      [rowAction('Approve', '✓', true) + rowAction('Decline', '✕'), 'row-actions'],
    ],
  },
};
const cell = (tag, [text, cls]) => `<${tag}${cls ? ` class="${cls}"` : ''}>${text}</${tag}>`;

test('a row’s buttons never cover its data, and stay in view without scrolling', async () => {
  // the maintainer, Nov 10: action buttons never cover table data, on any screen size.
  const problems = [];
  for (const [name, t] of Object.entries(ACTION_TABLES)) {
    const head =
        t.head.map((h) => cell('th', Array.isArray(h) ? h : [h])).join('') +
        '<th class="row-actions" aria-label="Actions"></th>',
      rows = [1, 2, 3].map(
        (i) =>
          `<tr>${t
            .row(i)
            .map((c) => cell('td', c))
            .join('')}</tr>`,
      );
    await withPage(
      `<section class="section-card"><div class="table-wrap dense-table"><table><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`,
      async (page, at) => {
        const found = await page.evaluate(() => {
          const out = [],
            wrap = document.querySelector('.table-wrap').getBoundingClientRect(),
            box = (el) => el.getBoundingClientRect(),
            seen = (el) => getComputedStyle(el).display !== 'none' && box(el).width > 0,
            hit = (a, b) =>
              a.left < b.right - 0.5 &&
              b.left < a.right - 0.5 &&
              a.top < b.bottom - 0.5 &&
              b.top < a.bottom - 0.5;
          for (const tr of document.querySelectorAll('tbody tr')) {
            const cells = [...tr.children].filter(seen),
              actions = tr.querySelector('.row-actions');
            for (const b of actions.querySelectorAll('button')) {
              const r = box(b);
              if (!b.innerText.trim()) out.push(b.getAttribute('aria-label') + ' shows no text');
              for (const td of cells)
                if (td !== actions && hit(r, box(td))) out.push('covers ' + td.textContent.trim());
              if (r.left < wrap.left - 0.5 || r.right > wrap.right + 0.5)
                out.push(b.getAttribute('aria-label') + ' is cut off');
            }
            for (const td of cells)
              if (box(td).right > wrap.right + 0.5)
                out.push(td.textContent.trim() + ' is out of view');
          }
          return out;
        });
        for (const f of new Set(found)) problems.push(`${name} at ${at}: ${f}`);
      },
    );
  }
  assert.deepEqual(problems, []);
});

test('a counted number shows the real value without animation frames', async () => {
  // The recap's score once read 52–54 for a 59–62 game: the count was stepped by animation
  // frames and the page stopped drawing them mid-count. CountUp (showcase.tsx) renders this
  // markup; with no animation frames at all, the number must still land on the real value.
  const countUp = (from, to) =>
    `<span class="count-up" style="--count-from:${from};--count-to:${to}"><span class="sr-only">${to}</span></span>`;
  const { chromium } = require('playwright'),
    browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
    await page.addInitScript(() => {
      window.requestAnimationFrame = () => 0;
    });
    await page.setContent(
      `<!doctype html><html><head><style>${styles()}</style></head><body><div class="dynasty-app is-themed">` +
        `<div class="recap-score"><strong id="counted"><span>${countUp(0, 59)}</span><i>–</i><span>${countUp(0, 62)}</span></strong></div>` +
        `<div class="recap-score"><strong id="plain"><span>59</span><i>–</i><span>62</span></strong></div>` +
        `</div></body></html>`,
    );
    // the page reads the real score from the first frame
    assert.equal(
      (await page.textContent('#counted')).replace(/\s/g, ''),
      '59–62',
      'the real score is in the page',
    );
    await page.waitForTimeout(1200);
    const [counted, plain] = await Promise.all(
      ['#counted', '#plain'].map((id) => page.locator(id).screenshot()),
    );
    assert.ok(counted.equals(plain), 'the counted score looks exactly like the real score');
    await page.close();
  } finally {
    await browser.close();
  }
});

test('a moment fits the screen: title, hero and buttons in view, a list shows only whole rows', async () => {
  // A class recap with every decision listed ran taller than the screen, then its last row ran off
  // the card. Every graphic list in a moment (a class's decisions, the season's changes, how each
  // member voted) shows the whole rows that fit and ends on one: no row cut off, no scroller, and
  // nothing past the screen. This is the markup showcase.tsx and graphic.tsx render, with long lists.
  const li = (i) =>
    `<li><span class="tag win">WR</span><b>Player ${i + 1}</b><span class="recruit-stars">★★★★</span><span class="school-name">Alabama</span></li>`;
  const list = (title, n) =>
    `<section class="graphic-list recap-around"><h3>${title}</h3><ul>${Array.from({ length: n }, (_, i) => li(i)).join('')}</ul></section>`;
  const head =
    `<header class="graphic-eyebrow"><p class="eyebrow named-sport">2027 Class</p></header>` +
    `<div class="graphic-title"><h2>National Signing Day</h2></div>`;
  const actions =
    `<footer class="graphic-actions moment-actions"><span class="graphic-actions-secondary"><button>View Class</button></span>` +
    `<button class="primary" id="go">Continue</button></footer>`;
  const moment = (inner) =>
    `<div class="showcase moment signing-stage" role="dialog"><div class="moment-body">${head}${inner}${actions}</div></div>`;
  const shapes = {
    'class recap': moment(
      `<div class="moment-mark"><div class="graphic-hero-stat"><strong>No. 4</strong><span>Class rank · A grade</span></div></div>` +
        `<p class="graphic-line"><span><b>24</b> signed</span></p>` +
        list('Decisions', 32),
    ),
    'season changes': moment(list('League Rules', 14) + list('Conferences', 20)),
    'member votes': moment(
      `<div class="vote-sides">${list('Yes · 24', 24)}${list('No · 18', 18)}</div>`,
    ),
  };
  // a member vote's moment as MomentStage renders it (the maintainer, Nov 11: the long headline ran into the
  // tally, the stamp and the members, and Continue covered the last rows): every part keeps its
  // own band of the screen
  const member = (i) =>
    `<li class="vote-school is-yes"><img class="school-logo" width="26" height="26" alt=""><span>Member School ${i + 1}</span></li>`;
  const side = (title, n) =>
    `<section class="graphic-list recap-around"><h3>${title}</h3><ul>${Array.from({ length: n }, (_, i) => member(i)).join('')}</ul></section>`;
  const vote = (yes, no) =>
    `<div class="showcase moment kind-vote" role="dialog"><div class="moment-body">` +
    `<header class="graphic-eyebrow"><p class="eyebrow named-sport">Conference Vote</p></header>` +
    `<div class="graphic-title"><h2>Expand the National Tournament to 72 Teams</h2></div>` +
    `<div class="moment-mark"><img class="school-logo" width="132" height="132" alt="">` +
    `<div class="graphic-hero-stat"><strong>${yes}–${no}</strong><span>12 needed</span></div>` +
    `<span class="vote-stamp is-passed">Passed</span></div>` +
    `<div class="vote-sides">${side(`Yes · ${yes}`, yes)}${side(`No · ${no}`, no)}</div>` +
    actions +
    `</div></div>`;
  shapes['member vote 17–0'] = vote(17, 0);
  shapes['member vote 12–5'] = vote(12, 5);
  shapes['member vote 30–22'] = vote(30, 22);
  const problems = [];
  for (const [shape, body] of Object.entries(shapes))
    await withPage(body, async (page, label) => {
      // after the moment's entrance animations, GraphicList ends each list on its last whole row
      await page.waitForTimeout(1600);
      await page.addScriptTag({ content: fitRowsScript() });
      await page.evaluate(() => fitRows(document.querySelector('.moment-body')));
      await page.focus('#go');
      const r = await page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const q = (s) => box(document.querySelector(s));
        const lists = [...document.querySelectorAll('.graphic-list')].map((card) => {
          const ul = box(card.querySelector('ul')),
            c = box(card),
            // a row's own bottom, above its divider
            rows = [...card.querySelectorAll('li')]
              .map((li) => ({
                left: box(li).left,
                top: box(li).top,
                bottom: box(li).bottom - parseFloat(getComputedStyle(li).borderBottomWidth),
              }))
              // the rows in view: one column wraps the rest off its right edge, a list in
              // columns cuts them off under its last whole row
              .filter((x) => x.left < ul.right - 1 && x.top < ul.bottom - 1),
            pad = parseFloat(getComputedStyle(card).paddingBottom);
          return {
            total: card.querySelectorAll('li').length,
            shown: rows.length,
            cut: rows.filter((x) => x.bottom > ul.bottom + 0.5 || x.bottom > c.bottom + 0.5).length,
            // the card closes on its last row: no empty band under it (a few pixels of the
            // entrance's scale aside)
            gap: Math.round(c.bottom - pad - rows.at(-1)?.bottom),
            scroller: ['auto', 'scroll'].includes(getComputedStyle(card).overflowY),
            top: c.top,
            bottom: c.bottom,
          };
        });
        // the parts of a vote moment never land on each other
        const parts = ['.graphic-title', '.moment-mark', '.vote-sides', '.graphic-actions']
            .map((s) => document.querySelector(s))
            .filter(Boolean),
          hit = (a, b) =>
            a.left < b.right - 1 &&
            b.left < a.right - 1 &&
            a.top < b.bottom - 1 &&
            b.top < a.bottom - 1,
          overlaps = parts.flatMap((a, i) =>
            parts
              .slice(i + 1)
              .filter((b) => hit(box(a), box(b)))
              .map((b) => `${a.className} over ${b.className}`),
          );
        const stamp = document.querySelector('.vote-stamp');
        if (stamp && document.querySelector('.vote-sides') && hit(box(stamp), q('.vote-sides')))
          overlaps.push('stamp over the members');
        return {
          overlaps,
          scrolled: document.querySelector('.showcase').scrollTop,
          title: q('.graphic-title').top,
          actions: q('.graphic-actions').bottom,
          actionsTop: q('.graphic-actions').top,
          lists,
          height: innerHeight,
        };
      });
      if (
        r.overlaps.length ||
        r.scrolled > 0 ||
        r.title < 0 ||
        r.actions > r.height ||
        r.lists.some(
          (l) =>
            (l.total && !l.shown) || l.cut || l.gap > 6 || l.scroller || l.bottom > r.actionsTop,
        )
      )
        problems.push(`${shape} ${label}: ${JSON.stringify(r)}`);
    });
  assert.deepEqual(problems, []);
});

test('every stage has the same frame: the eyebrow at the top, the rail on the bottom edge', async () => {
  // The eyebrow sat at a different height on every moment and the buttons floated under the
  // content. On every stage the eyebrow is pinned to the top edge and the actions to a rail
  // across the whole bottom edge, whatever is between them, and the main button is white. This
  // is the markup GraphicStage and graphic.tsx render.
  const stage = (kind, inner) =>
    `<div class="showcase moment tone-lit ${kind}" data-theme="dark" role="dialog" style="--school-primary:#c8102e;--school-secondary:#ffd200;--school-ink:#ffffff">` +
    `<div class="stage-floor"></div><div class="moment-lights"></div><div class="moment-body">` +
    `<header class="graphic-eyebrow"><p class="eyebrow named-sport">2026 Season in Review</p></header>` +
    inner +
    `<footer class="graphic-actions moment-actions"><span class="graphic-actions-secondary"><button>Skip All</button></span>` +
    `<button class="primary" id="go">Continue</button></footer></div></div>`;
  const title = `<div class="graphic-title"><h2>Conference Champions</h2></div>`,
    mark =
      `<div class="moment-mark"><div class="hero-logo"><img class="school-logo" width="132" height="132" alt=""></div>` +
      `<div class="graphic-hero-stat"><strong>31–17</strong><span>Over State</span></div></div>`,
    rows = Array.from(
      { length: 5 },
      (_, i) => `<li><b>Row ${i + 1}</b><span>Value</span></li>`,
    ).join(''),
    list = `<section class="graphic-list recap-around"><h3>Results</h3><ul>${rows}</ul></section>`,
    card = `<div class="recap-stage"><article class="recap-result is-win"><div class="recap-score"><div><b>Home</b></div><strong><span>31</span><i>–</i><span>17</span></strong><div><b>Away</b></div></div></article></div>`;
  const shapes = {
    'title only': stage('kind-milestone', title),
    'title and hero': stage('kind-bowl', title + mark),
    'hero and list': stage('kind-milestone', title + mark + list),
    recap: stage('kind-recap', card + list),
    'list only': stage('kind-changes', title + list),
  };
  const problems = [],
    tops = {};
  for (const [shape, body] of Object.entries(shapes))
    await withPage(body, async (page, label) => {
      // measure the frame where it lands: every entrance (the rail slides up last) has finished,
      // however long a loaded machine takes to run them
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished),
        ),
      );
      const r = await page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect(),
          rail = box('.graphic-actions'),
          go = document.querySelector('#go');
        return {
          eyebrow: Math.round(box('.graphic-eyebrow').top),
          railLeft: Math.round(rail.left),
          railRight: Math.round(innerWidth - rail.right),
          railBottom: Math.round(innerHeight - rail.bottom),
          main: getComputedStyle(go).backgroundColor,
          mainRight: box('#go').right > innerWidth / 2,
          wide: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });
      tops[label] ??= r.eyebrow;
      if (
        r.eyebrow !== tops[label] ||
        r.railLeft > 0 ||
        r.railRight > 0 ||
        r.railBottom !== 0 ||
        r.main !== 'rgb(255, 255, 255)' ||
        !r.mainRight ||
        r.wide
      )
        problems.push(
          `${shape} ${label}: ${JSON.stringify(r)} (eyebrow at ${tops[label]} elsewhere)`,
        );
    });
  assert.deepEqual(problems, []);
});

test('a list of games keeps its columns: marks, names and scores line up on every row', async () => {
  // An Upset mark pushed its row's school and score to the right of the rows without one, a
  // school with no rank started left of the ranked ones, and a marked row was taller. Every row
  // of a list has the same slots at the same widths. This is the markup ResultRow renders.
  const school = (name, rank, lost) =>
      `<span class="row-school${lost ? ' is-lost' : ''}"><img class="school-logo" width="24" height="24" alt=""><i>${rank || ''}</i><b>${name}</b></span>`,
    row = (mark, a, ar, b, br, us, them) =>
      `<li class="result-row"><span class="result-mark">${mark ? '<span class="tag word">Upset</span>' : ''}</span>` +
      school(a, ar) +
      `<span class="result-score">${us}<i>–${them}</i></span><span class="result-right">${school(b, br, true)}</span></li>`,
    rows = [
      row(true, 'State of Louisiana', 10, 'Alabama', 1, 27, 20),
      row(false, 'Texas', 0, 'Auburn Plains', 21, 38, 6),
      row(false, 'Michigan', 7, 'Florida', 0, 7, 3),
      row(true, 'Cincinnati', 0, 'State of Pennsylvania', 6, 103, 98),
    ].join(''),
    body =
      `<div class="showcase moment tone-lit kind-recap no-card" data-theme="dark"><div class="moment-body">` +
      `<section class="graphic-list recap-around"><h3>Results</h3><ul>${rows}</ul></section></div></div>`;
  const problems = [];
  await withPage(body, async (page, label) => {
    await page.waitForTimeout(600);
    const r = await page.$$eval('.graphic-list li', (lis) =>
      lis.map((li) => {
        const x = (s) => Math.round(li.querySelector(s).getBoundingClientRect().left),
          score = li.querySelector('.result-score').getBoundingClientRect();
        return {
          school: x('.row-school'),
          name: x('.row-school > b'),
          score: Math.round(score.left + score.width / 2),
          height: li.clientHeight,
        };
      }),
    );
    for (const key of ['school', 'name', 'score', 'height'])
      if (new Set(r.map((x) => x[key])).size > 1)
        problems.push(`${label}: rows differ in ${key}: ${JSON.stringify(r.map((x) => x[key]))}`);
  });
  assert.deepEqual(problems, []);
});

test('a member result row reads both schools: its note never crowds the opponent out', async () => {
  // A basketball tournament row carried its round's name ("VS · SEC TOURNAMENT") beside the
  // opponent: the note could not shrink, so it ran over the score and seed and cut the opponent
  // to one letter. A row's note is only where it was played; the event heads the list. Every
  // row with a note keeps the score clear and, where names show, the opponent readable.
  const school = (name, rank, lost) =>
      `<span class="row-school${lost ? ' is-lost' : ''}"><img class="school-logo" width="24" height="24" alt=""><i>${rank || ''}</i><b>${name}</b></span>`,
    row = (won, a, ar, note, b, br, us, them) =>
      `<li class="result-row"><span class="result-mark"><span class="tag ${won ? 'win' : 'loss'}">${won ? 'W' : 'L'}</span></span>` +
      school(a, ar) +
      `<span class="result-score">${us}<i>–${them}</i></span><span class="result-right"><small>${note}</small>${school(b, br, true)}</span></li>`,
    rows = [
      row(true, 'Mississippi State', 14, 'vs', 'State of Pennsylvania', 3, 103, 98),
      row(false, 'Texas', 0, 'at', 'Auburn', 21, 61, 77),
      row(true, 'Florida International', 9, 'vs', 'Saint Mary’s College', 12, 88, 70),
    ].join(''),
    body =
      `<div class="showcase moment tone-lit kind-recap no-card" data-theme="dark"><div class="moment-body">` +
      `<section class="graphic-list recap-around"><h3>SEC Tournament</h3><ul>${rows}</ul></section></div></div>`;
  const problems = [];
  await withPage(body, async (page, label) => {
    await page.waitForTimeout(600);
    const r = await page.$$eval('.graphic-list li', (lis) =>
      lis.map((li) => {
        const box = (s) => li.querySelector(s).getBoundingClientRect(),
          name = li.querySelector('.result-right .row-school > b'),
          shown = getComputedStyle(name).display !== 'none';
        return {
          clear: box('.result-score').right <= box('.result-right').left + 1,
          // a phone hides the note with the far name: only a shown note must sit in its column
          inside:
            getComputedStyle(li.querySelector('.result-right small')).display === 'none' ||
            box('.result-right small').left >= box('.result-right').left - 1,
          name: shown
            ? name.getBoundingClientRect().width / parseFloat(getComputedStyle(name).fontSize)
            : null,
        };
      }),
    );
    r.forEach((x, i) => {
      if (!x.clear || !x.inside) problems.push(`${label} row ${i}: note or score overlap`);
      if (x.name !== null && x.name < 4)
        problems.push(`${label} row ${i}: opponent cut to ${x.name.toFixed(1)}em`);
    });
  });
  assert.deepEqual(problems, []);
});

test('a stage is set in the display face, and its words stand over its lights and falling paper', async () => {
  // Captions, figures' words, list rows and chips on a stage were set in the body face beside
  // display-face headlines, and falling paper and the lights crossed the title and the score.
  // Every word on a stage is the display face, and the body is drawn over every layer behind it.
  const body =
    `<div class="showcase moment tone-lit kind-season" data-theme="dark"><div class="stage-floor"></div><div class="moment-lights"></div>` +
    `<canvas class="confetti"></canvas><div class="moment-body">` +
    `<header class="graphic-eyebrow"><p class="eyebrow">2026 Season in Review</p></header>` +
    `<div class="graphic-title"><h2 id="title">A Building Year</h2><p class="moment-line">Eight wins</p></div>` +
    `<div class="moment-mark"><div class="graphic-hero-stat"><strong>8–5</strong><span>No. 21</span></div></div>` +
    `<p class="graphic-line"><span><b>+$3.2M</b> net income</span><span><b>$41.0M</b> school funds</span></p>` +
    `<ul class="graphic-badges"><li>Island Bowl</li></ul>` +
    `<section class="graphic-list recap-around"><h3>Results</h3><ul>` +
    `<li class="tip-row"><span class="tag">1</span><b>Recruiting</b><span class="muted">Land your class</span></li>` +
    `<li class="poll-row"><b class="poll-rank">3</b><span>Maryland</span><span class="tag word">New</span></li></ul></section>` +
    `<footer class="graphic-actions moment-actions"><span class="graphic-actions-secondary"></span><button class="primary">Continue</button></footer></div></div>`;
  const problems = [];
  await withPage(body, async (page, label) => {
    await page.waitForTimeout(1300);
    const r = await page.evaluate(() => {
      const face = (el) => getComputedStyle(el).fontFamily.split(',')[0].trim(),
        display = face(document.querySelector('#title')),
        off = [...document.querySelectorAll('.moment-body *')]
          .filter((el) =>
            [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0),
          )
          .filter((el) => face(el) !== display)
          .map((el) => `${el.className || el.tagName}: ${face(el)}`),
        title = document.querySelector('#title').getBoundingClientRect(),
        top = document.elementFromPoint(title.left + title.width / 2, title.top + title.height / 2);
      return { off, over: !!top?.closest('.moment-body') };
    });
    if (r.off.length) problems.push(`${label}: not in the display face: ${r.off.join('; ')}`);
    if (!r.over) problems.push(`${label}: a layer is drawn over the title`);
  });
  assert.deepEqual(problems, []);
});

test('every position and result badge is the same size', async () => {
  // A class recap's WR badge was wider than its S badge, so the names didn't line up. Every code
  // badge is one size whatever its letters, and its letters fit: position and W/L tags in a
  // graphic's lists (football and basketball positions), the W/L dots under a game recap, and the
  // W/L mark in a table's result cell. This is the markup showcase.tsx and dense-table.tsx render.
  const codes = ['QB', 'WR', 'S', 'OL', 'K', 'PG', 'SF', 'C', 'W', 'L'];
  const tags = codes
    .map(
      (c, i) =>
        `<li><span class="tag ${i % 2 ? 'win' : 'loss'}">${c}</span><b>Player ${i + 1}</b></li>`,
    )
    .join('');
  const body =
    `<div class="showcase moment signing-stage"><div class="moment-body">` +
    `<section class="graphic-list recap-around"><h3>Decisions</h3><ul>${tags}</ul></section>` +
    `<div class="recap-dots"><button class="on w">W</button><button class="l">L</button><button class="w">W</button></div>` +
    `</div></div>` +
    `<table class="dense-table"><tbody>` +
    ['W', 'L', 'W']
      .map(
        (x, i) =>
          `<tr><td><span class="cell-result"><b class="${x.toLowerCase()}">${x}</b>${i ? '7–31' : '42–10'}</span></td></tr>`,
      )
      .join('') +
    `</tbody></table>`;
  const groups = {
    'list tags': '.graphic-list .tag',
    'recap dots': '.recap-dots button',
    'table results': '.cell-result b',
  };
  const problems = [];
  await withPage(body, async (page, label) => {
    await page.waitForTimeout(600);
    for (const [group, sel] of Object.entries(groups)) {
      const r = await page.$$eval(sel, (els) =>
        els.map((t) => ({
          text: t.textContent,
          width: t.getBoundingClientRect().width,
          height: t.getBoundingClientRect().height,
          fits: t.scrollWidth <= t.clientWidth || getComputedStyle(t).display === 'inline',
        })),
      );
      if (
        new Set(r.map((x) => x.width)).size > 1 ||
        new Set(r.map((x) => x.height)).size > 1 ||
        r.some((x) => !x.fits)
      )
        problems.push(`${group} ${label}: ${JSON.stringify(r)}`);
    }
  });
  assert.deepEqual(problems, []);
});

test('a graphic list row is one line at every size', async () => {
  // A class recap's decisions wrapped the school under some names and not others. This is the
  // markup SigningDay's decisions list renders, with short and long names.
  const names = ['Josh Herrera', 'Christopher Montgomery-Washington', 'Keon Olson', 'Tre Parks'];
  const rows = names
    .map(
      (n, i) =>
        `<li><span class="tag win">WR</span><b>${n}</b><span class="recruit-stars">${'★'.repeat(5 - (i % 3))}</span>` +
        `<span class="school-name">State of North Carolina</span></li>`,
    )
    .join('');
  const body =
    `<div class="showcase moment signing-stage"><div class="moment-body">` +
    `<section class="graphic-list recap-around"><h3>Decisions</h3><ul>${rows}</ul></section></div></div>`;
  const problems = [];
  await withPage(body, async (page, label) => {
    await page.waitForTimeout(600);
    const r = await page.$$eval('.graphic-list li', (lis) =>
      lis.map((li) => {
        const box = li.getBoundingClientRect(),
          kids = [...li.children].map((c) => c.getBoundingClientRect());
        return {
          lines: new Set(kids.map((k) => Math.round(k.top + k.height / 2))).size,
          inside: kids.every((k) => k.right <= box.right + 1),
          // the row itself, without the rule under it (the last row has none)
          height: li.clientHeight,
        };
      }),
    );
    if (r.some((x) => x.lines > 1 || !x.inside) || new Set(r.map((x) => x.height)).size > 1)
      problems.push(`${label}: ${JSON.stringify(r)}`);
  });
  assert.deepEqual(problems, []);
});

test('the live touch controls keep the middle of a landscape phone clear', async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 667, height: 375 },
      isMobile: true,
      hasTouch: true,
    });
    const css = fs.readFileSync(path.join(dir, 'styles/live-game.css'), 'utf8');
    await page.setContent(
      `<meta name="viewport" content="width=device-width,initial-scale=1">
      <style>${styles()}${css} body{margin:0}</style>
      <div class="dynasty-app"><div class="court-game">
        <div class="live-scoreboard">
          <div class="live-score-team"><b>CAR</b><strong class="live-score-number">101</strong><span>TO 3</span></div>
          <div class="live-score-team"><b>LOG</b><strong class="live-score-number">99</strong><span>TO 4</span></div>
          <div class="live-score-clock"><span>2nd</span><strong>12.1</strong></div>
          <span class="live-score-count">4</span>
        </div>
        <div class="court-touch">
        <span class="live-touch-stick"></span>
        <div class="live-touch-actions court-touch-actions">
          <button class="live-touch-action action-main">Shoot</button>
          <button class="live-touch-action action-inside">Pick</button>
          <button class="live-touch-action action-low">Pass</button>
          <button class="live-touch-action action-alt">Lob</button>
          <button class="live-touch-action action-outer">Protect</button>
          <div class="court-touch-moves">Moves</div>
        </div>
        <div class="court-touch-toolbar">
          <button class="touch-pause" aria-label="Pause"></button>
        </div>
      </div></div></div>`,
    );
    const keys = await page
      .locator('.live-touch-action')
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()));
    for (const key of keys) {
      assert.ok(key.width >= 44 && key.height >= 44, 'the actions fit a thumb');
      assert.ok(key.left > 667 / 2 && key.right <= 667 && key.bottom <= 375);
    }
    const stick = await page.locator('.live-touch-stick').boundingBox();
    assert.ok(stick.x >= 0 && stick.x + stick.width < 667 / 2 && stick.y + stick.height <= 375);
    const board = await page.locator('.live-scoreboard').boundingBox();
    assert.ok(board.height <= 48 && board.y + board.height <= 60, 'the score stays in one strip');
    assert.ok(await page.getByRole('button', { name: 'Pause' }).isVisible());
  } finally {
    await browser.close();
  }
});
