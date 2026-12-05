const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');

// The component standards: buttons, file pickers, toggles and chips look the same everywhere.
// See components/dynasty/styles/controls.css and components/dynasty/ui.tsx.
const root = path.join(__dirname, '../components/dynasty');
const exemptCss = new Set(['styles/tokens.css', 'styles/controls.css']);

// Custom controls (tabs, switches, picker cards, rows, name links) are registered in controls.css,
// in the :not(...) list of the action-button rule. They may size themselves; nothing else may.
const controlsCss = fs.readFileSync(path.join(root, 'styles/controls.css'), 'utf8');
const start = controlsCss.indexOf('button:where('),
  registry = controlsCss.slice(start, controlsCss.indexOf('.dynasty-app .file-button,', start));
const CUSTOM_CONTROLS = [...new Set(registry.match(/\.[a-z0-9-]+/g).map((c) => c.slice(1)))].concat(
  'th',
);
const SIZE_PROPS =
  /^(font-size|font-weight|font-family|padding(-[a-z]+)?|min-height|height|border-radius)$/;

function files(dir, ext) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full, ext);
    return entry.name.endsWith(ext) ? [path.relative(root, full)] : [];
  });
}

test('only controls.css sizes action buttons', () => {
  const problems = [];
  for (const file of files(root, '.css')) {
    if (exemptCss.has(file)) continue;
    const css = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    const rule = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = rule.exec(css))) {
      const selectors = m[1]
        .trim()
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /(^|[\s>+~])button\b|\.file-button|a\.button/.test(s));
      const loose = selectors.filter(
        (s) =>
          !CUSTOM_CONTROLS.some((c) => new RegExp('[.\\s>]' + c + '\\b|^' + c + '\\b').test(s)),
      );
      if (!loose.length) continue;
      const sized = m[2]
        .split(';')
        .map((d) => d.trim().split(':')[0].trim())
        .filter((p) => SIZE_PROPS.test(p));
      if (sized.length)
        problems.push(
          `${file}:${css.slice(0, m.index).split('\n').length + 1}: ${loose.join(', ')} sets ${sized.join(', ')}`,
        );
    }
  }
  assert.deepEqual(problems, [], 'Size buttons in styles/controls.css (small size or a new area)');
});

const screens = files(root, '.tsx').filter((f) => f !== 'ui.tsx' && !f.startsWith('broadcast/'));
function screenProblems(pattern) {
  const problems = [];
  for (const file of screens)
    fs.readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (pattern.test(line)) problems.push(`${file}:${i + 1}: ${line.trim()}`);
      });
  return problems;
}

test('lists of options use the system Select', () => {
  // A bare <select> draws the browser's own control, different on every device.
  assert.deepEqual(screenProblems(/<select\b/), [], 'Use Select from ./ui');
});

test('screens use no web-style expanders', () => {
  // A console game shows a section, a tab or a line of text instead of a click-to-expand block.
  assert.deepEqual(
    screenProblems(/<details\b|<summary\b/),
    [],
    'Use <Section>, <Tabs> or plain text',
  );
});

test('on/off settings and filters use Toggle or Chip', () => {
  assert.deepEqual(
    screenProblems(/type="checkbox"|type='checkbox'/),
    [],
    'Use <Toggle> for a setting or <Chip> for a filter from ./ui',
  );
});

test('file pickers use FileButton', () => {
  assert.deepEqual(
    screenProblems(/type="file"|className="file-button/),
    [],
    'Use <FileButton> from ./ui so it matches the buttons beside it',
  );
});

test('nothing exports game data: no CSV, JSON or save downloads', () => {
  // A brand new game: saves belong to the account or the device, and no screen exports stats,
  // schedules, brackets or saves. A universe file is the one thing a player saves to their device.
  const allowed = new Set(['components/dynasty/universes.ts']),
    problems = [],
    scan = (dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        return e.isDirectory() ? scan(full) : /\.(tsx?|mjs)$/.test(e.name) ? [full] : [];
      });
  const repo = path.join(__dirname, '..');
  for (const full of [...scan(root), ...scan(path.join(repo, 'lib'))]) {
    const rel = path.relative(repo, full);
    if (allowed.has(rel)) continue;
    fs.readFileSync(full, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (
          /\.download\s*=|\bdownload=|downloadFile|text\/csv|\.csv['"`]|Export (CSV|bracket|schedule)/.test(
            line,
          )
        )
          problems.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
  }
  assert.deepEqual(problems, [], 'No export or download buttons (CLAUDE.md: no import or export)');
});

test('picked options look the same everywhere: a filled card with a check', () => {
  // controls.css owns the picked look of choice cards, chips and switches. Other stylesheets may
  // only restyle a pick for the few controls that carry their own (school-colored play calls,
  // the founding map, the calendar's
  // picked day).
  const OWN_LOOK = /\.play-card|\.found-map|\.sport-switch|\.calendar-daynum/;
  const problems = [];
  for (const file of files(root, '.css')) {
    if (exemptCss.has(file)) continue;
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /([^{}]+)\{/g;
    let m;
    while ((m = rule.exec(css)))
      for (const s of m[1].split(',').map((x) => x.trim()))
        if (/\[aria-(pressed|checked)='true'\]|\.chosen\b/.test(s) && !OWN_LOOK.test(s))
          problems.push(`${file}:${css.slice(0, m.index).split('\n').length + 1}: ${s}`);
  }
  assert.deepEqual(problems, [], 'Picked options take their look from styles/controls.css');
  // every choice card area is in the shared rule, and the rule draws the check badge
  const AREAS = [
    '.sport-picker',
    '.school-picker',
    ".school-base [role='group']",
    '.conference-pick',
    '.found-plans',
    '.mode-choice',
    '.league-visibility',
    '.venue-choice',
    '.bowl-picks',
  ];
  const shared = controlsCss.slice(controlsCss.indexOf('Choice cards:'));
  for (const a of AREAS) assert.ok(shared.includes(a), a + ' uses the shared picked look');
  assert.match(shared, /::after\s*\{[^}]*mask:/, 'picked cards draw a check badge');
});

test('screens slide in without leaving a transform that would trap full-screen sheets', () => {
  // A transform kept on a screen (fill-mode both or forwards) makes position: fixed sheets
  // inside it as tall as the page, so their bottoms fall off the screen.
  const css = fs.readFileSync(path.join(root, 'styles/game-skin.css'), 'utf8');
  for (const m of css.matchAll(/animation:\s*(screen-enter|tile-in|postgame-in)[^;]*;/g))
    assert.doesNotMatch(m[0], /\b(both|forwards)\b/, m[0]);
});

test('main-menu screens open with the one Back button; inside a dynasty the left panel leads with Home', () => {
  // Each screen off the main menu starts with BackButton (ui.tsx), one level up.
  const opens = {
    'setup.tsx': 1,
    'menu-tile.tsx': 1,
    'overlay.tsx': 1,
    'universe-editor.tsx': 1,
    'leagues.tsx': 3,
    'quick-game.tsx': 1,
  };
  for (const [file, n] of Object.entries(opens)) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok((src.match(/<BackButton\b/g) || []).length >= n, file + ' opens with <BackButton>');
  }
  assert.match(
    fs.readFileSync(path.join(root, 'universe-picker.tsx'), 'utf8'),
    /<SettingsMenuScreen\s+page="universes"/,
  );
  assert.match(
    fs.readFileSync(path.join(root, 'menu-tile.tsx'), 'utf8'),
    /<Sheet[\s\S]*?className="console-menu-overlay console-submenu"[\s\S]*?\bback\b/,
  );
  // it is the only back control: no screen hand-builds one or sends a Main menu or Done button
  assert.deepEqual(
    screenProblems(
      /(\/>|>)\s*(Main menu|My dynasties|Back to [a-z ]+)\s*$|className="[^"]*screen-back/,
    ),
    [],
    'Use <BackButton> from ./ui',
  );
  const app = fs.readFileSync(path.join(root, 'app.tsx'), 'utf8');
  for (const home of ["'Home', Home", "'Office', Landmark"])
    assert.ok(app.includes(`['home', ${home}],\n  ['calendar', 'Calendar', CalendarDays]`));
  assert.doesNotMatch(app, /<BackButton\b/, 'top-level destinations use the navigation');
  for (const file of ['home-page.tsx', 'hoops/pages.tsx', 'commissioner.tsx'])
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /<CalendarButton\b/);
  for (const file of screens) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<a\s+className="game-brand[^"]*"\s+href="([^"]*)"/g))
      assert.equal(m[1], '/', `${file}: the logo links to the main menu`);
  }
  // the coached game keeps the header; only the phone tab bar steps aside for its control bar
  const skin = fs.readFileSync(path.join(root, 'styles/game-skin.css'), 'utf8');
  for (const m of skin.matchAll(/([^{}]*\.game-mode[^{}]*)\{[^{}]*display:\s*none/g))
    assert.doesNotMatch(m[1], /game-header|game-sidebar/, m[1].trim());
});

test('every Back button sits in the same spot: the first row of its screen, above its PageFrame', () => {
  // Back leads straight into the screen's PageFrame.
  // tests/design-layout.test.cjs checks the spot itself in a browser.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<BackButton\b[\s\S]*?\/>/g)) {
      const before = src.slice(0, m.index).trimEnd(),
        after = src.slice(m.index + m[0].length).trimStart(),
        line = src.slice(0, m.index).split('\n').length,
        first = /(<>|<[A-Za-z][^<>]*[^/<>]>|&& \()$/.test(before),
        next = after.startsWith('<PageFrame');
      // Task sheets use their dialog heading with the shared Back control.
      if (
        file === 'ui.tsx' ||
        (file === 'overlay.tsx' && m[0] === '<BackButton onClick={close} />')
      )
        continue;
      if (!first) problems.push(`${file}:${line}: Back is not the first thing on its screen`);
      if (!next) problems.push(`${file}:${line}: the screen's PageFrame doesn't follow Back`);
    }
  }
  const calendar = fs.readFileSync(path.join(root, 'calendar.tsx'), 'utf8');
  assert.match(calendar, /<div className="calendar-page">\s*<PageFrame\b/);
  assert.deepEqual(problems, [], "Put <BackButton> first, then the screen's <PageFrame>");
});

test('the call sheet opens on Suggested and shows one set of plays at a time', () => {
  const src = fs.readFileSync(path.join(root, 'call-sheet.tsx'), 'utf8'),
    sheet = src.slice(
      src.indexOf('export function CallSheet'),
      src.indexOf('export function UnitSheet'),
    );
  assert.match(sheet, /<Tabs\s[^>]*level=\{2\}/, 'the call sheet uses the shared browse tabs');
  assert.match(sheet, /useState<View>\('suggested'\)/);
  assert.match(sheet, /<CallDeck items=\{items\}/, 'only the current set of plays is drawn');
  const live = fs.readFileSync(path.join(root, 'live/live-football.tsx'), 'utf8');
  assert.match(
    live,
    /<CallSheet[\s\S]*?recent=\{rt\.recentCalls\(/,
    'Recent uses calls from the live game',
  );
});

test('every main-menu tile reads in Title Case: its name and its line', () => {
  // small words (a, and, or, with ...) stay lower case unless they start the text
  const SMALL = new Set([
      'a',
      'an',
      'and',
      'or',
      'the',
      'of',
      'to',
      'in',
      'on',
      'with',
      'for',
      'vs',
    ]),
    problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<MenuTile\b[\s\S]*?\/>/g))
      for (const [, prop, text] of m[0].matchAll(/\b(title|line|value)="([^"]+)"/g))
        text.split(/\s+/).forEach((w, i) => {
          const word = w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
          if (!word) return;
          const small = i > 0 && SMALL.has(word.toLowerCase());
          if (small ? word !== word.toLowerCase() : !/^[A-Z]/.test(word))
            problems.push(`${file}: ${prop} "${text}"`);
        });
  }
  assert.deepEqual([...new Set(problems)], [], 'Write menu tiles in Title Case');
});

test('every choice on a form has its own label', () => {
  // Separate choices (who can join, league type, sports) never share one unlabeled grid: each
  // is a <ChoiceGroup> (or a fieldset with a legend) over its own option cards.
  const problems = [];
  for (const file of screens) {
    const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      const near = lines.slice(Math.max(0, i - 3), i + 3).join('\n');
      // fieldsets that only switch a whole settings area off don't hold a choice
      if (/<fieldset\b/.test(line) && !/settings-fieldset/.test(line) && !/<legend\b/.test(near))
        problems.push(`${file}:${i + 1}: fieldset without a legend`);
      // option cards outside the game screens (play calls label themselves on the call sheet)
      if (
        /role="radiogroup"/.test(line) &&
        !/^call-sheet\.tsx$/.test(file) &&
        !/<ChoiceGroup\b|<legend\b/.test(near)
      )
        problems.push(`${file}:${i + 1}: option cards without their own label`);
    });
  }
  assert.deepEqual(problems, [], 'Put each choice in a <ChoiceGroup label="…"> from ./ui');
});

test('tabs look like a game, and each level looks different', () => {
  // Level 1 is a slanted plate, level 2 a segmented switch, level 3 round chips (styles/tabs.css).
  // Nothing brings back plain underlined web tabs or hand-made tab rows.
  const tabsCss = fs.readFileSync(path.join(root, 'styles/tabs.css'), 'utf8');
  for (const look of ['skewX', '.tabs-sub .tabs-list {', '.tabs-chips .tabs-list > button {'])
    assert.ok(tabsCss.includes(look), 'styles/tabs.css keeps ' + look);
  const problems = [];
  for (const file of files(root, '.css')) {
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      if (
        /tabs-list|role='tab'|role="tab"|aria-selected|inline-nav/.test(m[1]) &&
        /border-bottom(-color)?:|inset 0 -\d/.test(m[2])
      )
        problems.push(`${file}: ${m[1].trim()} underlines a tab`);
  }
  assert.deepEqual(problems, [], 'Tabs take their look from styles/tabs.css');
  assert.deepEqual(
    screenProblems(/role="tab"|className="inline-nav/).filter((p) => !p.startsWith('tabs.tsx:')),
    [],
    'Switch sections with <Tabs level={1|2|3}> from ./tabs',
  );
});

test('every school choice uses the one school picker', () => {
  // New dynasties, leagues, quick games and in-game forms all pick schools with SchoolPicker
  // (a full list) or SchoolField (a field that opens it) from ./school-picker. A plain dropdown of
  // schools or a hand-built school list fails.
  // any list of schools or teams turned into options, however it's filtered first
  const SCHOOLS =
    /seatsFor\(|DATA\.schools|allSchools\(|\b(schools|teams)(\s*\.filter\([^<]*?\))?\s*\.map\(|\bothers\.map\(/;
  const problems = [];
  for (const file of screens) {
    const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/<select\b/.test(line)) {
        const block = lines
            .slice(i, i + 24)
            .join(' ')
            .replace(/\s+/g, ' '),
          end = block.indexOf('</select>');
        const options = end < 0 ? block : block.slice(0, end);
        // a list of states made from the schools is a filter, not a school choice
        if (SCHOOLS.test(options) && !/\.state\)/.test(options))
          problems.push(`${file}:${i + 1}: a dropdown of schools`);
      }
      if (
        file !== 'school-picker.tsx' &&
        /className="[^"]*\b(school-picker|school-hero)\b/.test(line)
      )
        problems.push(`${file}:${i + 1}: a hand-built school list or school card`);
    });
  }
  assert.deepEqual(problems, [], 'Use <SchoolPicker>, <SchoolField> or <SchoolHero>');
});

test('dialogs come from overlay.tsx', () => {
  // Tasks open in <Sheet>, yes-or-no questions in askConfirm. Only the big-moment screens
  // draw their own full-screen layer: the one stage every moment stands on (GraphicStage in
  // graphic.tsx) and the champion banners.
  const OWN = new Set(['overlay.tsx', 'graphic.tsx', 'champion-banner.tsx']);
  const problems = screenProblems(
    /role="(alert)?dialog"|aria-modal|\bwindow\.(confirm|alert|prompt)\(|[^.\w](confirm|alert)\(/,
  ).filter((p) => !OWN.has(p.split(':')[0]));
  assert.deepEqual(problems, [], 'Use <Sheet> or askConfirm from ./overlay');
  const LAYERS = new Set([
    'styles/overlay.css',
    'styles/showcase.css',
    'styles/champion-banner.css',
    'styles/base.css',
    'styles/shell-mobile.css',
    'styles/team-builder.css',
    // the live game fills the screen like a console game, under the sheets it opens (football,
    // basketball)
    'live/live.css',
    'styles/live-game.css',
  ]);
  const fixed = files(root, '.css')
    .filter((f) => !exemptCss.has(f) && !LAYERS.has(f))
    .flatMap((f) =>
      fs
        .readFileSync(path.join(root, f), 'utf8')
        .split('\n')
        .flatMap((l, i) => (/position:\s*fixed/.test(l) ? [`${f}:${i + 1}`] : [])),
    );
  assert.deepEqual(fixed, [], 'Floating layers belong to overlay.css (sheets) or the shell');
});

test('inline styles carry data, never looks', () => {
  // style={{…}} may set a measured value (a bar's width, a position, a school's color or a CSS
  // variable). Spacing, type and fixed colors come from the stylesheets; raw colors in markup
  // are only for the drawn illustrations (portraits, the play diagram).
  const ART = new Set(['portrait.tsx']);
  const problems = screenProblems(
    /style=\{\{[^}]*\b(margin|padding|gap|font|lineHeight|letterSpacing|borderRadius)[A-Za-z]*:/,
  );
  for (const p of screenProblems(
    /(fill|stroke|stopColor|color|background)[=:]\s*\{?\s*['"]#[0-9a-f]{3,8}['"]|rgba?\(/i,
  ))
    if (!ART.has(p.split(':')[0]) && !/useState\(|value=/.test(p)) problems.push(p);
  assert.deepEqual(problems, [], 'Move the look into a stylesheet with tokens');
});

// The design system is DESIGN_SYSTEM.md (the core) plus one file per area under docs/design.
function designAreaFiles() {
  return fs
    .readdirSync(path.join(__dirname, '../docs/design'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => '../docs/design/' + f);
}

test('DESIGN_SYSTEM.md names checks that exist', () => {
  // The design system file is the source of truth; every rule it says is checked must be a test.
  // Rules about how the game behaves live in docs/GAME_RULES.md and name their checks the same way.
  const doc = ['../DESIGN_SYSTEM.md', '../docs/GAME_RULES.md', ...designAreaFiles()]
    .map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8'))
    .join('\n')
    .replace(/\s+/g, ' ');
  // a game rule's check may play the game, so it can live in any test file
  const tests = fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith('.test.cjs'))
    .map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8'))
    .join('\n');
  const named = [...doc.matchAll(/Checked by: `([^`]+)`/g)].map((m) => m[1]);
  assert.ok(named.length >= 15, 'DESIGN_SYSTEM.md lists its checks');
  // the contrast checks run once per theme, named `${theme}: <name>`
  for (const name of named)
    assert.ok(
      // (a name with an apostrophe in it is written in double quotes)
      tests.includes(`test('${name}'`) ||
        tests.includes(`test("${name}"`) ||
        tests.includes(`: ${name}\``),
      'no test named: ' + name,
    );
});

test('the design system holds rules, not history: no names or dates in it', () => {
  // The design system says how the game looks and reads, and nothing else. Who asked for a rule
  // and when belongs in docs/DESIGN_DECISIONS.md; how the game behaves belongs in
  // docs/GAME_RULES.md. The core stays short: an area's detail lives in its file under
  // docs/design, and the core names every one of them so a session knows what to read.
  const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const core = read('../DESIGN_SYSTEM.md');
  const problems = [];
  for (const file of ['../DESIGN_SYSTEM.md', ...designAreaFiles()])
    read(file)
      .split('\n')
      .forEach((line, i) => {
        const where = `${file.replace('../', '')}:${i + 1}`;
        if (/\bMimi\b|\btesters?\b/i.test(line)) problems.push(`${where}: names who asked`);
        if (
          /\((?:[^()]*[\s,])?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}[^()]*\)/.test(
            line,
          )
        )
          problems.push(`${where}: carries a date`);
      });
  assert.deepEqual(problems, [], 'Move the history to docs/DESIGN_DECISIONS.md');
  for (const f of ['docs/GAME_RULES.md', 'docs/DESIGN_DECISIONS.md']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f + ' exists');
    assert.ok(core.includes(f), 'DESIGN_SYSTEM.md points to ' + f);
  }
  for (const f of designAreaFiles())
    assert.ok(
      core.includes(f.replace('../', '')),
      'DESIGN_SYSTEM.md names ' + f.replace('../', ''),
    );
  const words = core.split(/\s+/).length;
  assert.ok(words <= 6000, `The core is ${words} words: move an area's detail to docs/design`);
});

test('an empty list says so in the shared empty state', () => {
  // DESIGN_SYSTEM.md, States: an empty list is the one .empty-state box naming what is missing,
  // never a loose muted line styled per screen. A ListDetail panel before a row is picked
  // ("No coach picked") is that component's own placeholder.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(
      /<(p|li|div|span)\b([^>]*)>\s*((?:No|Nothing|None|Nobody)\b[^<{};,]{2,60})<\/\1>/g,
    )) {
      const text = m[3].trim();
      if (/empty-state/.test(m[2]) || / picked\.?$/.test(text) || text.split(/\s+/).length > 6)
        continue;
      problems.push(`${file}: "${text}"`);
    }
  }
  assert.deepEqual(problems, [], 'Give the line className="empty-state"');
});

test('every fact list is the shared Readout: no screen hand-builds a <dl>', () => {
  // A hand-built list of labels and values misses the Readout's look (a preview in a plain box,
  // values shaded like labels). Only the shared components write a <dl>.
  const shared = new Set(['ui.tsx', 'school-picker.tsx', 'page-frame.tsx']);
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (shared.has(file)) continue;
    fs.readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/<dl[\s>]/.test(line)) problems.push(`${file}:${i + 1}`);
      });
  }
  assert.deepEqual(problems, [], 'Use Readout (or Facts in a list row) from ./ui');
});

test('both sports share the pause sheet and show camera options over the game', () => {
  const live = (file) => fs.readFileSync(path.join(root, 'live', file + '.tsx'), 'utf8');
  const menu = live('pause-menu');
  for (const [page, label] of [
    ['camera', 'Camera'],
    ['controls', 'Controls'],
    ['graphics', 'Graphics'],
  ]) {
    assert.match(menu, new RegExp(`data-setting="${label}"[\\s\\S]*?setPage\\('${page}'\\)`));
  }
  assert.match(menu, /settingsPanels\[page\]/);

  const football = live('live-football');
  const basketball = live('hoops-live-game');
  assert.match(football, /camera=\{\s*<FootballCameraSettings/);
  assert.match(football, /controls=\{\s*<FootballControlsSettings/);
  assert.match(basketball, /camera=\{\s*<BasketballCameraSettings/);
  assert.match(basketball, /controls=\{\s*<BasketballControlsSettings/);
  assert.match(
    menu,
    /<Sheet title="Camera Options" className="camera-preview-sheet" back close=\{settings\}>/,
  );
  assert.match(live('pause-camera'), /preview\(profile\)[\s\S]*?preview\(true\)/);
  const style = fs.readFileSync(path.join(root, 'live/pause-menu.css'), 'utf8');
  assert.match(
    style,
    /\.overlay-backdrop:has\(> \.overlay-panel\.camera-preview-sheet\) \{[^}]*background: transparent;[^}]*backdrop-filter: none;/,
  );
  assert.match(live('pause-controls'), /<PauseSettingsPanel[\s\S]*?title="Controls"/);
  assert.match(live('graphics-settings'), /<PauseSettingsPanel title="Graphics">/);
});

test('Quick Play uses one roster board and live games reuse the substitution and box score boards', () => {
  const live = (file) => fs.readFileSync(path.join(root, 'live', file + '.tsx'), 'utf8');
  const quick = fs.readFileSync(path.join(root, 'quick-game.tsx'), 'utf8');
  assert.match(quick, /Edit Lineup/);
  assert.match(quick, /<QuickLineup\s+school=\{schools\[0\]\}/);
  for (const sport of ['football', 'basketball']) {
    const editor = live('quick-' + sport + '-lineup');
    assert.match(editor, /<QuickRosterBoard/);
  }
  const menu = live('pause-menu');
  assert.match(menu, /\['stats', 'Stats'\]/);
  assert.match(live('game-box-score'), /\['players', 'Player Stats'\]/);
  const lineup = live('lineup-console');
  assert.match(lineup, /lineup-comparison/);
  assert.match(lineup, /reserve &&[\s\S]*?Sub In/);
  assert.match(live('quick-basketball-lineup'), /<QuickRosterBoard[\s\S]*?rotation=\{\{/);
  const roster = live('quick-roster-board');
  assert.equal([...roster.matchAll(/<table\b/g)].length, 1);
  assert.match(roster, /table.rows.map[\s\S]*?<Select[\s\S]*?<Stepper/);
  assert.match(lineup, /className="num lineup-rating">\{p\.overall\}/);
  assert.doesNotMatch(lineup, /<Grade\b|attributes\.slice/);
  for (const sport of ['football', 'hoops']) {
    const timeout = live(sport + '-timeout');
    assert.match(timeout, /<GameTimeout/);
    assert.match(timeout, /\['lineup', 'Lineup'\]/);
    assert.match(timeout, /\['stats', 'Stats'\]/);
  }
  assert.match(live('game-timeout'), /<LiveScoreStrip/);
});

test('both live finals share the result graphic and Box Score review', () => {
  const live = (file) => fs.readFileSync(path.join(root, 'live', file + '.tsx'), 'utf8');
  assert.match(live('live-football'), /<LivePostgame\s+sport="football"/);
  assert.match(live('hoops-live-game'), /<LivePostgame\s+sport="mbb"/);
  for (const file of ['live-football', 'hoops-live-game']) {
    assert.match(live(file), /allowPortrait=\{final\}/);
    assert.match(live(file), /stats=\{<(FootballGameBoxScore|BasketballBoxScore)/);
  }
  const postgame = live('live-postgame');
  assert.match(postgame, /<GraphicStage[\s\S]*?<GraphicHeroStat/);
  assert.match(postgame, /<Sheet\s+title="Box Score"[\s\S]*?\{stats\}/);
  assert.match(postgame, /onClick=\{onContinue\}/);
});

test('the design system lists every shared component', () => {
  // A shared piece nobody can find gets hand-built again. Every component the shared files export
  // is named in DESIGN_SYSTEM.md, and so is every design test file in its test command.
  const doc = fs.readFileSync(path.join(__dirname, '../DESIGN_SYSTEM.md'), 'utf8');
  const missing = [];
  for (const file of [
    'ui.tsx',
    'overlay.tsx',
    'dense-table.tsx',
    'graphic.tsx',
    'page-frame.tsx',
    'tabs.tsx',
    'list-detail.tsx',
    'school-picker.tsx',
    'venue-board.tsx',
    'play-art.tsx',
    'call-sheet.tsx',
  ]) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/^export function ([A-Z]\w*)/gm))
      if (!doc.includes('`' + m[1] + '`')) missing.push(`${file}: ${m[1]}`);
  }
  assert.deepEqual(missing, [], 'Add the component to the Components table in DESIGN_SYSTEM.md');
  const command = doc.split('\n').find((line) => line.includes('pnpm test tests/design-'));
  assert.ok(command, 'DESIGN_SYSTEM.md gives the command that runs the design tests');
  const unlisted = fs
    .readdirSync(__dirname)
    .filter((f) => /^design-.*\.test\.cjs$/.test(f) && !command.includes('tests/' + f));
  assert.deepEqual(unlisted, [], 'Add the design test file to the command in DESIGN_SYSTEM.md');
});

test('every venue is the one VenueBoard, drawn from the campus in 3D', () => {
  // A stadium or arena is built on one board in both sports: a picture of the campus, the
  // venue's facts, and its builds as one table. No screen lists venue builds by hand or draws a
  // campus of its own.
  const own = [];
  for (const f of [...files(root, '.tsx'), ...files(root, '.ts')]) {
    if (f === 'venue-board.tsx' || f.startsWith('campus/') || f.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    if (/venuePlans\(|campusView\(|arenaView\(/.test(src)) own.push(f);
  }
  assert.deepEqual(own, [], 'Use VenueBoard and CampusPicture from venue-board.tsx');
  for (const file of ['facilities.tsx', 'hoops/program.tsx'])
    assert.match(
      fs.readFileSync(path.join(root, file), 'utf8'),
      /<VenueBoard[\s\S]*?sport="(football|basketball)"/,
      file + ' shows its venue on the VenueBoard',
    );
});

test('buttons are buttons: no pills, outlines or arrow links', () => {
  // An action is a full-size <button>: .primary or the plain secondary (styles/controls.css),
  // drawn for school colors on banners. Pill-shaped action buttons, outlined link-buttons and
  // dressed-up .text-link "buttons" fail. Chips, segmented switches, tab chips and other
  // registered pickers keep their pill shape.
  const PILL_CONTROLS =
    /chip|segmented|density-toggle|sport-switch|tabs-|recap-dots|calendar-daynum|game-sidebar|school-picker|sport-picker|choice|conference-pick|found-plans|mode-choice|league-visibility|venue-choice|bowl-picks|school-base/;
  const problems = [];
  for (const file of files(root, '.css')) {
    if (exemptCss.has(file)) continue;
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim().replace(/\s+/g, ' '),
        body = m[2],
        line = css.slice(0, m.index).split('\n').length + 1;
      const action =
        /button|\.text-link|(^|[\s,>])a(\b|\[)|-btn\b|-link\b|-go\b|-skip\b|-cta\b/.test(sel);
      if (action && /radius-pill|999px/.test(body) && !PILL_CONTROLS.test(sel))
        problems.push(`${file}:${line}: ${sel} is a pill button`);
      if (
        /\.text-link/.test(sel) &&
        /(background|box-shadow|border)\s*:\s*(?!none|0|transparent)/.test(body)
      )
        problems.push(`${file}:${line}: ${sel} dresses a text link as a button`);
    }
  }
  assert.deepEqual(problems, [], 'Use <button> or <button className="primary">');
  assert.deepEqual(
    screenProblems(/className="[^"]*\b(hero-play|hero-sim|moment-go|moment-skip|moment-tree)\b/),
    [],
    'Banner actions are .primary and plain buttons',
  );
  // a text link is a quiet word in a sentence, never an arrowed call to action
  const arrowed = [];
  for (const file of screens) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(
      /<button[^>]*className="[^"]*text-link[^"]*"[^>]*>([\s\S]*?)<\/button>/g,
    ))
      if (/<ArrowRight\b|→/.test(m[1]))
        arrowed.push(file + ': ' + m[1].replace(/\s+/g, ' ').trim());
  }
  assert.deepEqual(arrowed, [], 'Make it a <button>, without the arrow');
});

// The classes that draw a shared card: .panel, .section-card, and every class that rides along
// with them in a screen (className="section-card friends-panel", <Section className="…">).
function cardClasses() {
  const cards = new Set(['panel', 'section-card']);
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/className=["'{`(]+([^"'`}]*)/g)) {
      const list = m[1].split(/\s+/);
      if (list.includes('panel') || list.includes('section-card'))
        list.filter((c) => /^[a-z][a-z0-9-]+$/.test(c)).forEach((c) => cards.add(c));
    }
    for (const m of src.matchAll(/<Section\b[^>]*className=["']([^"']+)/g))
      m[1].split(/\s+/).forEach((c) => cards.add(c));
  }
  return cards;
}

test('cards keep their card look: no stylesheet flattens one', () => {
  // A card is rounded, filled and padded wherever it shows, a sheet included. A screen's
  // stylesheet may move a card but never strip its corners, fill, edge, lift or padding.
  // A card drawn inside another card renders without its card class instead.
  const cards = cardClasses(),
    system = new Set(['styles/tokens.css', 'styles/controls.css', 'styles/depth.css']),
    flat =
      /^(border-radius:\s*0\b|background:\s*(none|transparent)|border:\s*(0|none)\b|box-shadow:\s*none|padding:[^;]*\b0\b)/,
    problems = [];
  for (const file of files(root, '.css')) {
    if (system.has(file) || exemptCss.has(file)) continue;
    const css = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = m[1]
        .split(',')
        .map((s) => s.trim())
        .filter((s) =>
          s
            .split(/[\s>+~]+/)
            .pop()
            .split('.')
            .slice(1)
            .some((c) => cards.has(c.replace(/[:[].*/, ''))),
        );
      const bad = m[2]
        .split(';')
        .map((d) => d.trim())
        .filter((d) => flat.test(d));
      if (selectors.length && bad.length)
        problems.push(
          `${file}:${css.slice(0, m.index).split('\n').length}: ${selectors.join(', ')} sets ${bad.join('; ')}`,
        );
    }
  }
  assert.deepEqual(
    problems,
    [],
    'Keep the card look; drop the card class instead of flattening it',
  );
});

test('a sheet never repeats its own title inside', () => {
  // The sheet's head names it. A card or heading inside saying the same thing again is noise.
  const sources = Object.fromEntries(
      files(root, '.tsx').map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]),
    ),
    body = (name) => {
      for (const [file, src] of Object.entries(sources)) {
        const at = src.search(new RegExp('function ' + name + '\\b'));
        if (at < 0) continue;
        const end = src.slice(at + 1).search(/\n(export )?function /);
        return { file, text: src.slice(at, end < 0 ? undefined : at + 1 + end) };
      }
    },
    repeats = (text, title) =>
      text
        .split('\n')
        .filter(
          (line) =>
            !/!bare &&|bare \?/.test(line) &&
            (line.includes(`title="${title}"`) ||
              line.includes(`title={'${title}'}`) ||
              new RegExp(
                `<h[23]>\\s*${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*</h[23]>`,
                'i',
              ).test(line)),
        ),
    problems = [];
  for (const [file, src] of Object.entries(sources)) {
    // setModal({ title: 'Friends', body: <FriendsPanel … />  and  <Sheet title="New league">…
    for (const m of src.matchAll(/title:\s*'([^']+)',\s*body:\s*(?:\(\s*)?<([A-Z]\w+)([^>]*)/g)) {
      if (/\bbare\b/.test(m[3])) continue;
      const comp = body(m[2]);
      if (comp && repeats(comp.text, m[1]).length)
        problems.push(
          `${file}: the "${m[1]}" sheet shows ${m[2]}, which repeats "${m[1]}" (${comp.file})`,
        );
    }
    for (const m of src.matchAll(/<Sheet\b[^>]*title="([^"]+)"[\s\S]*?<\/Sheet>/g))
      for (const line of repeats(m[0].slice(m[0].indexOf('>') + 1), m[1]))
        problems.push(`${file}: the "${m[1]}" sheet repeats its title: ${line.trim()}`);
  }
  assert.deepEqual(
    problems,
    [],
    'Drop the inner heading (pass bare) or give the sheet its own title',
  );
});

test('copy is short: no paragraph of explanation on a screen', () => {
  // A screen shows facts, not essays. A line of text is one short sentence; how a system works
  // belongs in the numbers and labels, not in a paragraph under them.
  const LIMIT = 160,
    problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)) {
      // data in braces (names, lists, numbers) counts as one word; only written copy counts
      let text = m[1];
      while (/\{[^{}]*\}/.test(text)) text = text.replace(/\{[^{}]*\}/g, 'X');
      text = text
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (text.length > LIMIT)
        problems.push(
          `${file}:${src.slice(0, m.index).split('\n').length}: ${text.length} characters: ${text.slice(0, 70)}…`,
        );
    }
  }
  assert.deepEqual(problems, [], `Cut it to one short line (under ${LIMIT} characters)`);
});

test('no hint lines: a line of fixed copy shows only when it earns its place', () => {
  // A line of written text with no data in it (four words or more in a <p> or <small>) is a hint,
  // and hints are kept to an absolute minimum: the screen, its labels and its numbers explain
  // themselves. Empty states ("No games yet") and the line under an option inside a choice
  // button don't count.
  //
  // EARNED is not frozen. When a new line truly earns its place (a warning before something
  // can't be undone, a status the player must act on, a unit under a number), add its exact text
  // here in the same change. Never add a line that explains how a system or the screen works.
  const EARNED = new Set([
      'A year of its TV payout, from the treasury',
      'No offers are out. Only walk-ons join you on signing day.',
      'Arena, practice facility and NIL raises',
      'Put him on your board or offer him, and your staff reports where he stands each week.',
      'Bigger programs are watching. Extend him to keep him through the coming carousel.',
      'Build a program. Make your history.',
      'Discard this unfinished game? The matchup will remain unplayed.',
      'Doesn’t count toward your record.',
      'Bigger programs are watching. An extension keeps him through the carousel.',
      'If he does not start most games next season, he is much more likely to leave the year after.',
      'Percentages are equal / audience / results.',
      'Qualification applies when the next field is selected; a field already set stays.',
      'Friends need a connection.',
      'His unit finished top 25 and bigger programs want him. Extend him to keep him, or let him go and add him to your coaching tree.',
      'It lives only in this browser. Sign in to keep a copy on your account and play it on any device.',
      'Leave this game? Your staff finishes it.',

      'Only unattached coaches are available during the season.',
      'The league’s scheduling rules are locked for every member.',
      'Online leagues need a connection, and this copy of the game can’t reach them right now.',
      'Open. The head coach covers this alone.',
      'Open for next season',
      'Paid once at season settlement',
      'Per member per year',
      'Retiring a tradition ends it at once and does not refund its cost.',
      'Sign in to add friends.',
      'Sponsors pay for the whole department',
      'This dynasty also changed on another device. Restore the synced version; a checkpoint keeps your current progress.',
      'This league is full.',
      'This removes the dynasty and its checkpoints for good. It can’t be undone.',
      'Tickets + concessions / parking',
      'Tradition keeps support above this',
      'Win share fans expect from the preseason view',
      'YOUR COLLEGE FOOTBALL UNIVERSE',
      'Your visit is done, so rival bids show their exact amounts.',
      'for an average opponent',
    ]),
    problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.includes('broadcast')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<(p|small)\b([^>]*)>([^<{}]*?)<\/\1>/g)) {
      const text = m[3].replace(/\s+/g, ' ').trim();
      if (text.split(' ').length < 4 || EARNED.has(text)) continue;
      // An empty state names what is missing in a few words; a longer one explains the system.
      if (
        (/empty-state/.test(m[2]) || /^(No|Nothing|None)\b/.test(text)) &&
        text.split(' ').length <= 6
      )
        continue;
      const before = src.slice(0, m.index);
      if (before.lastIndexOf('<button') > before.lastIndexOf('</button>')) continue;
      problems.push(`${file}:${before.split('\n').length}: ${text}`);
    }
    // The shared Empty state is held to the same few words.
    for (const m of src.matchAll(/<Empty>([^<{}]*?)<\/Empty>/g)) {
      const text = m[1].replace(/\s+/g, ' ').trim();
      if (text.split(' ').length <= 6 || EARNED.has(text)) continue;
      problems.push(`${file}:${src.slice(0, m.index).split('\n').length}: ${text}`);
    }
    // A section's help line is a hint too. A switch's line under its label says what the switch
    // does, like the line under a choice, so it doesn't count.
    for (const m of src.matchAll(/\bhelp=["']([^"'{}]+)["']/g)) {
      const text = m[1].replace(/\s+/g, ' ').trim(),
        before = src.slice(0, m.index);
      if (text.split(' ').length < 4 || EARNED.has(text)) continue;
      if (before.lastIndexOf('<Toggle') > before.lastIndexOf('/>')) continue;
      problems.push(`${file}:${before.split('\n').length}: ${text}`);
    }
    // ...and so is one built in an expression (help={'You can sign… ' + 'Longer terms…'}):
    // each written sentence in it is held to the same rule.
    for (const m of src.matchAll(/\bhelp=\{/g)) {
      let depth = 0,
        end = m.index + m[0].length - 1;
      for (; end < src.length; end++) {
        if (src[end] === '{') depth++;
        else if (src[end] === '}' && --depth === 0) break;
      }
      const before = src.slice(0, m.index);
      if (before.lastIndexOf('<Toggle') > before.lastIndexOf('/>')) continue;
      for (const [, text] of src.slice(m.index, end).matchAll(/'([^'\n]*[a-z][^'\n]*)'/g)) {
        const line = text.replace(/\s+/g, ' ').trim();
        if (line.split(' ').length < 4 || EARNED.has(line)) continue;
        problems.push(`${file}:${before.split('\n').length}: ${line}`);
      }
    }
  }
  // The confirm sheet's notes come from the engine: a written note with no data in it is a hint.
  const decisions = fs.readFileSync(
    path.join(__dirname, '..', 'lib', 'dynasty', 'decisions.ts'),
    'utf8',
  );
  for (const m of decisions.matchAll(/notes\.push\(\s*((?:'[^']*'\s*,?\s*)+)\)/g))
    for (const [, text] of m[1].matchAll(/'([^']*)'/g))
      if (text.split(' ').length >= 4 && !EARNED.has(text))
        problems.push(`decisions.ts:${decisions.slice(0, m.index).split('\n').length}: ${text}`);
  assert.deepEqual(
    problems,
    [],
    'Cut the hint line, or add it to EARNED if it truly earns its place',
  );
});

// A phrase written as one template string ({`No ${league} draft yet.`}, see "One phrase, one
// string") reads as the text it renders. `templateChildren(jsx, text, value)` rewrites each such
// child: its literal parts through `text`, each ${…} through `value`.
function templateChildren(jsx, text, value) {
  let out = '',
    i = 0;
  // the end of the template literal that opens at `at` (just past its closing backtick)
  const templateEnd = (at) => {
    let j = at + 1;
    while (j < jsx.length && jsx[j] !== '`') {
      if (jsx[j] === '\\') j += 2;
      else if (jsx[j] === '$' && jsx[j + 1] === '{') j = expressionEnd(j + 2);
      else j++;
    }
    return j + 1;
  };
  // the end of a ${…} expression that starts at `at` (just past its closing brace)
  const expressionEnd = (at) => {
    let j = at,
      depth = 1;
    while (j < jsx.length && depth) {
      const c = jsx[j];
      if (c === '`') j = templateEnd(j);
      else if (c === "'" || c === '"') {
        j++;
        while (j < jsx.length && jsx[j] !== c) j += jsx[j] === '\\' ? 2 : 1;
        j++;
      } else {
        if (c === '{') depth++;
        else if (c === '}') depth--;
        j++;
      }
    }
    return j;
  };
  while (i < jsx.length) {
    const at = jsx.indexOf('{`', i);
    if (at < 0) break;
    out += jsx.slice(i, at);
    let j = at + 2,
      literal = '',
      rendered = '';
    while (j < jsx.length && jsx[j] !== '`') {
      if (jsx[j] === '\\') {
        literal += jsx[j + 1];
        j += 2;
      } else if (jsx[j] === '$' && jsx[j + 1] === '{') {
        const end = expressionEnd(j + 2);
        rendered += text(literal) + value(jsx.slice(j + 2, end - 1));
        literal = '';
        j = end;
      } else literal += jsx[j++];
    }
    out += rendered + text(literal);
    i = j + 2; // past the closing backtick and brace
  }
  return out + jsx.slice(i);
}

test('no hint lines with values in them: a line that explains a system is still a hint', () => {
  // A line that mixes values with six or more words of fixed text ("Fans remember three
  // seasons: this one counts half…") is checked the same way: values are written as … below.
  // Warnings, actionable status and data lines earn their place; add the exact line here in the
  // same change. Never add a line that explains how a system or the screen works.
  const EARNED = new Set([
    'A new tradition costs … and builds over about five seasons. Up to ….',
    'A no to a counter ends talks for the year. An escalator starts …% lower and rises …% every season.',
    'A school that leaves pays half a year of TV money per year left, up to five. …',
    'Average of the first five ratings (…)',
    'Book up to … games and an early-season event. Staff fill the rest.…',
    'Calls the …: game-day grade … · … players grow… … …',
    'Champion to the 24-team FCS playoff…',
    'Committed to … in the real … class; he leans that way.',
    'Committed to … in the real … class; leans that way.',
    'Department net … · basketball from its last closed season',
    'Estimates until settlement.… …… Paid after the playoff.',
    'Every member’s mood drops, its rivals’ most, and …’s athletic director won’t forget it. Its share of the TV pool stays with the members who remain.',
    'Head coach since … · …–… here, …–… career · Dev … · Rec … · Game … · age …',
    'Leaders before this dynasty come from ….',
    'NIL left for next season:… …. A broken promise costs you with recruits for two seasons.',
    'Open offers … a season against … of NIL room. …',
    'Paid by … to its old conference; a bonus helps cover it',
    'Proposal: play … . … of … agreed…. It takes effect at the next step once everyone agrees.',
    'Ranked in the final poll … time… … · … ten-win season … …',
    'Recent seasons against expectations:… … (newest first)',
    'Staff ceiling estimate: … ± … football ability · … confidence',
    'The league set its scheduling rules when it started. They stay the same for every member. …',
    'The selection committee publishes its first ranking after week …. This is how it would rank teams today.',
    'The … is signed with … through …: … a year…. Talks reopen when it ends.',
    'This agreement also covers …. Basketball TV money renews with it, for the same number of years.',
    'This schedule: … games / … weeks. Rules below apply to the next generation.',
    'Transfer buyout: …, taken from the package',
    'You can renew in the deal’s last season (…).',
    'Your ballot is in. You can change it until the week is played.',
    'gets a notice that you’re on the field. If you don’t both play it, both schools’ game plans decide it when the week advances.',
    'kicks off. Your return team is set.',
    '… . Handle it, then pick a day again.',
    '… brings all its sports: … join the… … at the next basketball season and take its basketball TV share and tournament money.',
    '… doesn’t include … of the game’s schools. Unchecked schools are left out.',
    '… is leaving. Pick from the short list; if you don’t choose, your athletic director hires the top name when the calendar moves on.',
    '… of the treasury is free after open offers and bonuses.',
    '… offered … … a year. Match it with a five-year extension, or let the coach go and pick a replacement after the carousel.',
    '… open membership … expire when the next season begins.',
    '… open … and no offers out. Make offers or let your staff recruit.',
    '… projected returning · … expiring contracts · Entry readiness… …',
    '… schools will move to the visible Unassigned area. Assign them before applying the alignment.',
    '… total · … to the player a year ·… … left to spend next season',
    '… will play in this conference’s next generated schedule.',
    '… · home and away alternate each year',
    '… … created in this browser before signing in.',
    '…% a year · about … a season · up to … owed',
    '…% of the TV pool each year',
    '…% projected stadium occupancy ·… … average home attendance',
    '…. Last four in: . First four out:… .',
  ]);
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.includes('broadcast')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(
      /<(p|small)\b((?:[^>{]|\{[^}]*\})*)>((?:[^<]|<(?!\/?(?:p|small)\b))*?)<\/\1>/g,
    )) {
      if (!m[3].includes('{') || /empty-state/.test(m[2])) continue;
      let text = templateChildren(
          m[3],
          (t) => t,
          () => '{…}',
        ),
        prev;
      do {
        prev = text;
        text = text.replace(/\{[^{}]*\}/g, '…');
      } while (text !== prev);
      text = text
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (text.split(' ').filter((w) => /[A-Za-z]{2,}/.test(w)).length < 6) continue;
      if (EARNED.has(text)) continue;
      const before = src.slice(0, m.index);
      if (before.lastIndexOf('<button') > before.lastIndexOf('</button>')) continue;
      problems.push(`${file}:${before.split('\n').length}: ${text}`);
    }
  }
  assert.deepEqual(
    problems,
    [],
    'Cut the hint line, or add it to EARNED if it truly earns its place',
  );
});

test('no hint lines inside expressions: a written sentence picked by a condition is still a hint', () => {
  // Copy chosen by a ternary or written as a string in a line ({x ? 'A sentence…' : 'Another…'})
  // is held to the same rule as plain text. Values are written as … below. Add a line that
  // truly earns its place (a warning, an actionable status) here in the same change.
  const EARNED = new Set([
    '% dilution of any incumbent’s projected TV payout',
    'A gift: the school’s mood rises with the size of the grant.',
    'A win, a big opponent and a full stadium help.',
    'A zone gives up more threes and offensive rebounds.',
    'Applied to join · that conference decides first',
    'Calling every play at your own pace.',
    'Changes save to this universe right away.',
    'Costs …. On the air two seasons later, paying 2% of the TV pool a year, growing to 10%.',
    'Current demand does not cover the added upkeep.',
    'Dinners, visits and attention for …. Once per school each season.',
    'Every game school plays in this universe.',
    'Every offer fits even if all of them are accepted.',
    'Facilities and team strength carry it.',
    'Goes to a member vote: … yes, … no today (… needed). …',
    'If every player says yes, players decide best first and … lower-ranked offer… would run out of budget or roster spots: …${x.atRisk.length > 6 ?',
    'If every prospect says yes, the best decide first and … lower-ranked offer… would run out of budget or roster spots: …${exposure.atRisk.length > 6 ?',
    'In a league, every member has to agree before anything changes.',
    'It’s the start of the athletic year: you can add or drop a sport now.',
    'Leaderboards aren’t answering right now. Try again in a moment.',
    'Leaderboards need you to be online.',
    'Member vote: … yes, … no today (… needed).',
    'No offers are out, so no transfers join you in this window.',
    'No offers are out, so nobody signs with you today.',
    'No other school has offered yet.',
    'No signed players match these filters.',
    'Nobody signed with you this time.',
    'Offer open · decides before next season · exit fee',
    'Offseason window · decisions close when you advance',
    'On the air since …: … to the treasury this season.',
    'Only … fits under …’s revenue-sharing cap, so the grant is ….',
    'Pays back in … … at current demand.',
    'Per school per year, after the office share',
    'Place the … unassigned schools to save.',
    'Play clock: about 10 minutes, calls on a 10-second clock.',
    'Play it live together, or both game plans decide it when the week advances.',
    'Play it now, or your game plan plays it when the week advances.',
    'Projected field if the season ended today',
    'Protects every incumbent’s projected TV payout',
    'Ran out of budget or roster spots before reaching:',
    'Rated games aren’t answering right now. Try again in a moment.',
    'Rated games need you to be online.',
    'Repaid in equal parts after each of the next … seasons. Up to … outstanding per school….',
    'Replacement opens before week one with no results. Saving draft rules preserves current games and picks.',
    'Replacement preserves a checkpoint and removes schedule edits. Recruiting stays intact.',
    'Scout your options · membership decisions open in offseason review',
    'Sharper evaluations and more visit slots:',
    'Straight-up defense; your perimeter defenders matter most.',
    'Tap again to move the campus.',
    'Tap the map where your campus will be.',
    'The class every dynasty in this universe gets.',
    'The game’s schools in their standard conferences, with generated rosters.',
    'The next chance comes at the turn of the athletic year.',
    'The press forces turnovers and speeds the game up.',
    'These lead the class; generated recruits fill in below them.',
    'This league is in season. You take over your conference office at the next step.',
    'This league is in season. You take over your school from the CPU at the next step.',
    'Under construction since …; on the air in ….',
    'You can change your vote until the committee meets.',
    'You decide this alone. … of … members disagree and will remember it.',
    'You decide. … of … members would disagree.',
    'You have changes that are not saved yet.',
    'Your copy is in My universes.',
    'base roster, the same in every new dynasty',
    'champions meet in the Legacy Classic',
    'facilities, +3 fan support and a fresh start on facility wear.',
    'is on the field, waiting for you.',
    'He took an official visit to your campus.',
    '… game … left out of this universe.',
    '…’s player budget is already at the revenue-sharing cap. A recruiting grant can’t add to it.',
  ]);
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.includes('broadcast')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(
      /<(p|small|Empty|span)\b((?:[^>{]|\{[^}]*\})*)>((?:[^<]|<(?!\/?(?:p|small|Empty|span)\b))*?)<\/\1>/g,
    )) {
      if (m[1] === 'span' && !/fine-print/.test(m[2])) continue;
      if (!m[3].includes('{')) continue;
      const before = src.slice(0, m.index);
      if (before.lastIndexOf('<button') > before.lastIndexOf('</button>')) continue;
      for (const [, q, body] of templateChildren(
        m[3],
        () => ' ',
        (e) => ' ' + e + ' ',
      ).matchAll(/(['`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
        const text = (q === '`' ? body.replace(/\$\{[^}]*\}/g, '…') : body)
          .replace(/\s+/g, ' ')
          .trim();
        if (text.split(' ').filter((w) => /[A-Za-z]{2,}/.test(w)).length < 6) continue;
        if (EARNED.has(text)) continue;
        problems.push(`${file}:${before.split('\n').length}: ${text}`);
      }
    }
  }
  assert.deepEqual(
    problems,
    [],
    'Cut the hint line, or add it to EARNED if it truly earns its place',
  );
});

test('every screen opens with the one PageFrame, named like its place in the navigation', () => {
  // the frame is the only page header: no screen builds its own .page-title or a loose <h1>
  assert.deepEqual(
    screenProblems(/className=[{"'][^}"']*page-title|<h1\b/).filter(
      (p) =>
        !p.startsWith('page-frame.tsx') &&
        // the title screen's game name and the loading screens' names are not page headers
        !/^app\.tsx:\d+: <h1>$/.test(p) &&
        !/^leagues\.tsx:\d+: <h1>\{s\.league\.name\}<\/h1>$/.test(p),
    ),
    [],
    'Open the screen with <PageFrame> from ./page-frame',
  );
  // a title is the screen's name, never a slogan: the navigation's words, or a named thing
  const names = new Set([
    'Home',
    'Calendar',
    'Team',
    'Recruiting',
    'School',
    'World',
    'Office',
    'Members',
    'Support',
    'Conference',
    'National',
    'Leagues',
    'Online Leagues',
    'Create League',
    'League Lobby',
    'My Universes',
    'College Dynasties',
    'Quick Play',
    'Quick Game',
    'New Dynasty',
    'Athletic Director',
    'Commissioner',
  ]);
  const problems = [];
  for (const file of screens) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<PageFrame[\s\S]*?\btitle=(?:"([^"]*)"|\{([^}]*)\})/g)) {
      const words =
        m[1] !== undefined
          ? [m[1]]
          : [...m[2].matchAll(/(?:^\s*|[?:]\s*)'([^']*)'/g)].map((x) => x[1]);
      for (const w of words) if (!names.has(w)) problems.push(`${file}: title "${w}"`);
    }
  }
  assert.deepEqual(problems, [], 'Name the screen as the navigation does');
});

test('the main menu looks the same for everyone: school colors only inside a dynasty', () => {
  const app = fs.readFileSync(path.join(root, 'app.tsx'), 'utf8'),
    stadium = fs.readFileSync(path.join(root, 'title-stadium.tsx'), 'utf8');
  assert.doesNotMatch(app, /(schoolStyle|conferenceStyle)\(lastSave/, 'no last-save colors');
  assert.match(app, /<TitleStadium \/>/, 'the title stadium takes no school');
  assert.doesNotMatch(
    stadium,
    /schoolColors|schoolLogo/,
    'the title stadium wears the game colors',
  );
});

test('buttons on school colors keep their own look in every state', () => {
  // A button that sits on the school's colors (a matchup, a moment, a banner) never takes the
  // school's colors when hovered, focused or pressed, or it melts into what it sits on.
  const surfaces =
    /\.(moment-actions|home-hero-actions|feature-panel|matchup-large|champion-[a-z-]+|showcase-[a-z-]+|moment-[a-z-]+)\b/;
  const problems = [];
  for (const file of files(root, '.css')) {
    const css = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1];
      if (!/button|\.button/.test(sel) || !/:(hover|focus-visible|active)/.test(sel)) continue;
      if (!surfaces.test(sel)) continue;
      for (const d of m[2].split(';'))
        if (/^\s*(background|background-color|color)\s*:.*--school-/.test(d))
          problems.push(`${file}: ${sel.trim().replace(/\s+/g, ' ')} { ${d.trim()} }`);
    }
  }
  assert.deepEqual(problems, [], 'Keep the button light or dark in every state; lift it instead');
});

test('cards show their detail as a Readout, never a stack of plain text lines', () => {
  // Three or more sibling paragraphs make a wall of text: put the facts in a Readout (ui.tsx),
  // a status in StatusFlag, and keep at most one or two short lines.
  const problems = [];
  const para = /^(\{[^}]*&&\s*)?<p[\s>]/;
  for (const file of screens) {
    const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const indent = lines[i].search(/\S/);
      if (indent < 0 || !para.test(lines[i].trim())) continue;
      const run = [i];
      for (let j = i + 1; j < lines.length; j++) {
        const ind = lines[j].search(/\S/),
          t = lines[j].trim();
        if (ind < 0 || ind > indent) continue;
        if (ind < indent) break;
        if (/^(<\/p>|\)\})/.test(t)) continue;
        const opens = /^\{.*&& \($/.test(t) && /^\s*<p[\s>]/.test(lines[j + 1] || '');
        if (para.test(t) || opens) run.push(j);
        else break;
      }
      if (run.length >= 3) problems.push(`${file}:${i + 1}: ${run.length} lines of text in a row`);
      i = run[run.length - 1];
    }
  }
  assert.deepEqual(problems, [], 'Use Readout and StatusFlag from ./ui');
});

test('headers carry no bar beside them', () => {
  // A header shows it leads its card by its color (the school's accent) and the rule under it,
  // never a vertical bar or line drawn beside it.
  const problems = [];
  for (const file of files(root, '.css')) {
    if (file.startsWith('broadcast/')) continue;
    const css = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const heads = m[1]
        .split(',')
        .filter((s) =>
          /(^|[\s>.])(h1|h2|h3|section-heading|section-title)\b[^,]*::?(before|after)/.test(s),
        );
      if (heads.length) problems.push(`${file}: ${heads.join(', ').trim()}`);
      for (const s of m[1].split(','))
        if (
          /(^|[\s>])(h1|h2|h3)\b\s*$/.test(s.trim()) &&
          /border-left\s*:|box-shadow:\s*inset\s+\d+px\s+0/.test(m[2])
        )
          problems.push(`${file}: ${s.trim()} draws a side line`);
    }
  }
  assert.deepEqual(problems, [], 'Color the header instead of drawing a bar beside it');
});

test('a confirmation that spends or returns money shows the amounts in a Readout', () => {
  // Money a choice turns on (a price, what is left, what comes back) sits in the Confirm's
  // `facts` tiles, so the player sees the numbers at a glance instead of reading them in a sentence.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/askConfirm\(\{([\s\S]*?)\n\s*\}\)/g)) {
      const message = /message:([\s\S]*?)(?:\n\s*(?:facts|confirm|danger|title):|$)/.exec(m[1]);
      if (message && /money\(/.test(message[1])) problems.push(file + ': ' + message[1].trim());
    }
  }
  assert.deepEqual(problems, [], 'Put the amounts in `facts`, not in the message');
});

test('every big-moment graphic is built from graphic.tsx, in one order', () => {
  // A player's eye learns one layout for every graphic: eyebrow, title and line, the hero (a
  // logo, a score, a card, with the main number set in it), the line of figures, badges, lists, then the actions with the main button
  // on the right. Graphics use the shared parts, never their own eyebrow, band or footer.
  const ORDER = [
      'GraphicEyebrow',
      'GraphicTitle',
      'moment-mark',
      'GraphicLine',
      'GraphicBadges',
      'GraphicList',
      'GraphicActions',
    ],
    RAW =
      /className="(moment-eyebrow|moment-line|moment-actions|showcase-actions|showcase-head|recap-meta)/,
    problems = [];
  for (const file of files(root, '.tsx')) {
    if (file === 'graphic.tsx') continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(
      /\nexport function (\w+)[\s\S]*?(?=\nexport function |\nfunction |$)/g,
    )) {
      const body = m[0];
      if (!/className=\{?['"`](showcase|moment-banner)[ '"]|<GraphicStage\b/.test(body)) continue;
      const raw = RAW.exec(body);
      if (raw) problems.push(`${file}: ${m[1]} draws its own ${raw[1]}`);
      if (!body.includes('<GraphicEyebrow'))
        problems.push(`${file}: ${m[1]} has no GraphicEyebrow`);
      // Each stage or branch of a graphic runs in order; a new title or the end of an
      // actions row starts the next one.
      const marks = [];
      ORDER.forEach((k, rank) => {
        // the hero: a moment's logo mark or a banner's strip of schools
        const needles =
          k === 'moment-mark'
            ? ['className="moment-mark"', 'className="moment-scoreline"']
            : ['<' + k];
        for (const needle of needles)
          for (let i = body.indexOf(needle); i >= 0; i = body.indexOf(needle, i + 1))
            marks.push({ i, k, rank });
      });
      marks.sort((x, y) => x.i - y.i);
      let last = -1;
      for (const { k, rank } of marks) {
        if (k === 'GraphicTitle' && last >= rank) last = rank;
        else if (rank < last) problems.push(`${file}: ${m[1]} puts ${k} out of order`);
        last = k === 'GraphicActions' ? -1 : Math.max(last, rank);
      }
    }
  }
  assert.deepEqual(problems, [], 'Build graphics from graphic.tsx in the shared order');
});

test('every full-screen moment stands on GraphicStage, with one white main button that reads Continue', () => {
  // Recaps were web dialogs over a blurred page while other moments were full-screen stages, the
  // main button was white on one, grey on the next, and read Next or Continue by turns. Every
  // moment is the one GraphicStage (always drawn dark, eyebrow pinned to the top, actions on the
  // bottom rail); its main button is white in every state and takes the player on with Continue.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file === 'graphic.tsx') continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (/className=\{?['"`]showcase (moment|recap|welcome)\b/.test(src))
      problems.push(file + ': builds its own stage');
    if (/showcase-panel/.test(src)) problems.push(file + ': a moment in a dialog panel');
    if (/<GraphicStage\b/.test(src) && /['"`>{]\s*Next\b/.test(src))
      problems.push(file + ': a stage button reads Next');
  }
  const stage = fs.readFileSync(path.join(root, 'graphic.tsx'), 'utf8');
  if (!/export function GraphicStage[\s\S]*?data-theme="dark"/.test(stage))
    problems.push('graphic.tsx: GraphicStage is drawn with the dark palette');
  const controls = fs.readFileSync(path.join(root, 'styles/controls.css'), 'utf8'),
    hover = /button\.primary:hover:not\(:disabled\)\s*\{([^}]*)\}/.exec(
      controls.slice(controls.indexOf('Buttons on a colored stage')),
    );
  if (!hover || !/background:\s*var\(--glare\);/.test(hover[1]))
    problems.push('controls.css: the stage main button stays white on hover');
  for (const css of ['styles/showcase.css', 'styles/bracket-board.css'])
    if (/\.showcase-panel|\.showcase\.recap\b/.test(fs.readFileSync(path.join(root, css), 'utf8')))
      problems.push(css + ': styles a dialog recap');
  assert.deepEqual(problems, [], 'Build the moment with GraphicStage');
});

test('numbers read as lines or sit in the hero, never as single stat tiles', () => {
  // A label over a value in a box of its own, repeated in a row, reads as filler. Screens put
  // their numbers in a Readout (ruled lines, a bar where there is a ceiling); graphics put the
  // main number in the hero (GraphicHeroStat) and the rest in one GraphicLine.
  const BANNED =
      /\b(StatTiles|GraphicFacts|Metric)\b|className="[^"]*\b(stat-tiles|metric|metric-grid|office-metrics|graphic-facts|gate-values|finance-breakdown|school-class-ranks|profile-facts|roster-totals|health-parts|big-number|pay-breakdown|budget-bar)(?![-\w])/,
    TILE = /<div[^>]*>\s*<(span|small|dt)>[^<{]*<\/\1>\s*<strong[\s>]/,
    problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8'),
      banned = BANNED.exec(src),
      tile = TILE.exec(src);
    if (banned) problems.push(`${file}: ${banned[0]}`);
    if (tile) problems.push(`${file}: hand-built label-over-value tile`);
  }
  for (const file of files(root, '.css')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8'),
      banned =
        /\.(stat-tiles|metric|metric-grid|graphic-facts|big-number|pay-breakdown|budget-bar)(?![-\w])/.exec(
          src,
        );
    if (banned) problems.push(`${file}: ${banned[0]}`);
  }
  assert.deepEqual(problems, [], 'Use Readout, GraphicHeroStat and GraphicLine');
});

test('a table whose rows can be picked shows the picked row in ListDetail', () => {
  // Picking a row opens its detail beside the table (a sheet on a phone), never a modal of its own
  // or a card that pushes the table down.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (/className=\{?\(?['"`]pickable\b/.test(src) && !src.includes('<ListDetail'))
      problems.push(file);
  }
  assert.deepEqual(problems, [], 'Wrap the table in ListDetail');
});

test('dense tables draw schools, conferences and results with the shared cells', () => {
  // A logo and a name hand-built inside a table cell drifts in size and spacing from table to
  // table; SchoolCell, ConferenceCell and ResultCell keep every table alike.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file === 'dense-table.tsx') continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (!src.includes('dense-table')) continue;
    const cells = src.match(/<td[^>]*>(?:(?!<\/td>)[\s\S])*?<\/td>/g) || [];
    for (const cell of cells)
      if (/<(SchoolLogo|ConferenceLogo)\b/.test(cell))
        problems.push(`${file}: ${cell.slice(0, 60)}`);
  }
  assert.deepEqual(problems, [], 'Use SchoolCell, ConferenceCell or ResultCell');
});

test('every table is the dense table, and money in it lines up on the right', () => {
  // One table look everywhere: sticky header, one-line rows, numbers right-aligned, and phones
  // dropping the `col-wide` columns.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<table[\s>]/g)) {
      const before = src.slice(Math.max(0, m.index - 300), m.index),
        wrap = before.lastIndexOf('table-wrap');
      if (wrap < 0 || !/^table-wrap dense-table/.test(before.slice(wrap)))
        problems.push(`${file}: a table outside .table-wrap.dense-table`);
    }
    if (/wide-only/.test(src)) problems.push(`${file}: wide-only (use col-wide)`);
    for (const m of src.matchAll(/<td(?<attrs>[^>]*)>\s*\{E\.money\(/g))
      if (!/\bnum\b/.test(m.groups.attrs)) problems.push(`${file}: money cell without num`);
  }
  assert.deepEqual(problems, [], 'Wrap tables in table-wrap dense-table; mark money cells num');
});

test('grade badges are the shared Grade', () => {
  // One letter-grade badge: app-parts Grade. A local copy drifts in markup and colors.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file === 'app-parts.tsx') continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (/['"]rating rating-/.test(src)) problems.push(`${file}: hand-built grade badge`);
    if (/function Grade\b/.test(src)) problems.push(`${file}: its own Grade component`);
  }
  assert.deepEqual(problems, [], 'Use Grade from app-parts for letter grades');
});

test('the school quick view is a neutral card: the logo carries the school colors', () => {
  const css = fs.readFileSync(path.join(root, 'styles/game-skin.css'), 'utf8');
  const rule = css.match(/\n\.school-hero \{([^}]*)\}/);
  assert.ok(rule, '.school-hero rule');
  assert.doesNotMatch(rule[1], /--school-|gradient/, 'no school fill on the quick view');
});

test('every grade badge is the same size whatever its letter', () => {
  // A, A+ and B- badges line up: the shared badge has one width in em, so a plus or minus never
  // widens it. Places may change its font size and padding, never its width, and nothing may
  // stretch it (flex: 1 on a parent's spans did once).
  const problems = [];
  let base = false;
  for (const file of files(root, '.css')) {
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = m[1]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /\.rating(-(large|none|[a-f]))?(\.rating-large)?$/.test(s));
      if (!selectors.length) continue;
      const body = m[2];
      if (selectors.includes('.rating')) {
        base = /inline-size:\s*[\d.]+em/.test(body) && /white-space:\s*nowrap/.test(body);
        continue;
      }
      if (selectors.every((s) => s.endsWith('.rating.rating-large'))) {
        // the player-card size: a fixed square
        if (
          !/\bwidth:\s*(\d+px)/.test(body) ||
          body.match(/\bwidth:\s*(\d+px)/)[1] !== (body.match(/\bheight:\s*(\d+px)/) || [])[1]
        )
          problems.push(`${file}: ${selectors.join(', ')} is not a fixed square`);
        continue;
      }
      if (
        /(^|[;\s])(min-|max-)?(width|inline-size)\s*:|(^|[;\s])flex(-grow|-basis)?\s*:(?!\s*none\b)/.test(
          body,
        )
      )
        problems.push(`${file}: ${selectors.join(', ')} sizes a grade badge`);
    }
  }
  assert.ok(base, '.rating sets one inline-size in em and never wraps');
  assert.deepEqual(problems, [], 'Grade badges take their width from the shared badge only');
});

test('every data table sorts by its columns', () => {
  // Tables of stats, numbers or players sort from their headings (`useSort` or `SortHeader` in
  // dense-table.tsx). A table whose order is the point (a schedule, a ledger, a bracket, a ballot)
  // says so with a `fixed order:` comment just before it.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    // the headings sort; a separate sort picker would be a second control for the same thing
    if (/aria-label="Sort /.test(src)) problems.push(`${file}: a sort picker beside a table`);
    for (const m of src.matchAll(/<table[\s>]/g)) {
      const before = src.slice(Math.max(0, m.index - 400), m.index),
        end = src.indexOf('</thead>', m.index),
        thead = end < 0 ? '' : src.slice(m.index, end);
      if (/fixed order:/.test(before)) continue;
      if (/\bhead\(|<SortHeader\b/.test(thead)) continue;
      const line = src.slice(0, m.index).split('\n').length;
      problems.push(`${file}:${line}`);
    }
  }
  assert.deepEqual(problems, [], 'Sort these tables with useSort, or mark them fixed order');
});

test('football and basketball tables and tabs use the same words', () => {
  // One vocabulary for both sports (DESIGN_SYSTEM.md, Copy and words): a player's year is his Class
  // (Fr, So, Jr, Sr, RS), ratings are Ability and Potential, a rank column is #, height and
  // weight are their own Ht and Wt columns, pay is a Contract, and tabs about the player's own
  // things say Your, never My.
  const banned = new Map([
    ['Yr', 'Class'],
    ['OVR', 'Ability'],
    ['POT', 'Potential'],
    ['Rk', '#'],
    ['Rank', '#'],
    ['Rtg', 'Rating'],
    ['★', 'Stars'],
    ['Prospect', 'Player'],
    ['Position', 'Pos'],
    ['Height / weight', 'Ht and Wt'],
    ['W–L', 'Record'],
    ['Pay', 'Contract'],
    ['NIL', 'Contract'],
  ]);
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8'),
      line = (i) => src.slice(0, i).split('\n').length;
    for (const m of src.matchAll(/\bhead\(\s*'([^']*)'|<th\b[^>]*>([^<{]+)<\/th>/g)) {
      const label = (m[1] ?? m[2]).trim();
      if (banned.has(label))
        problems.push(`${file}:${line(m.index)} column "${label}" is "${banned.get(label)}"`);
    }
    for (const m of src.matchAll(/\[\s*'[\w-]+',\s*['`]My [^'`]*['`]\s*\]/g))
      problems.push(`${file}:${line(m.index)} a "My" tab: say "Your"`);
  }
  assert.deepEqual(problems, [], 'Use the shared words from DESIGN_SYSTEM.md, Copy and words');
});

test('every table wears the one game look, and Team is your own team in both sports', () => {
  // dense-tables.css gives every table its scoreboard header plate; no other stylesheet repaints
  // a table header, so the look stays the same on every screen
  const styles = path.join(root, 'styles'),
    problems = [];
  for (const f of fs.readdirSync(styles).filter((f) => f.endsWith('.css'))) {
    if (['dense-tables.css', 'base.css', 'tokens.css'].includes(f)) continue;
    const css = fs.readFileSync(path.join(styles, f), 'utf8');
    // the postgame stat sheet sits on the school's colored stage, a big moment, not a page
    for (const m of css.matchAll(/([^{}]*\bth\b[^{}]*)\{([^}]*)\}/g))
      if (/\bbackground\b/.test(m[2]) && !/postgame-stats/.test(m[1]))
        problems.push(`${f}: ${m[1].trim()} repaints a table header`);
  }
  // every column is ruled off from the next (the maintainer, Nov 6: tables need vertical dividers)
  const dense = fs.readFileSync(path.join(styles, 'dense-tables.css'), 'utf8');
  if (!/\.table-wrap tbody td \+ td \{\s*border-left: 1px solid/.test(dense))
    problems.push('dense-tables.css: table columns lost their vertical dividers');
  // the Team page has no school picker, search or "find players" row in either sport; other
  // schools' rosters open from their school card
  const team = fs.readFileSync(path.join(root, 'team.tsx'), 'utf8');
  if (/<SchoolField|aria-label="Search roster"|Find players/.test(team))
    problems.push('team.tsx: Team carries a school picker, search or Find players');
  assert.deepEqual(problems, [], 'Keep tables on the shared look; keep Team to your own team');
});

test('only recruiting lists carry search and filters, and nothing filters to power teams', () => {
  // lists outside recruiting show everything; editors and pickers keep their own find box
  const allowed = [
      'recruiting.tsx',
      'hoops/pages.tsx', // its search sits on the recruiting board only
      'school-picker.tsx',
      'universe-editor.tsx',
      'universe-picker.tsx',
      'import-review.tsx',
      'friends.tsx',
    ],
    problems = [];
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const f = path.join(dir, d.name);
      return d.isDirectory() ? walk(f) : f.endsWith('.tsx') ? [f] : [];
    });
  for (const f of walk(root)) {
    const rel = path.relative(root, f).split(path.sep).join('/'),
      src = fs.readFileSync(f, 'utf8');
    if (/Power (teams )?only|powerOnly/.test(src)) problems.push(rel + ': power-only filter');
    if (allowed.includes(rel) || /^broadcast\//.test(rel)) continue;
    if (/aria-label="Search |placeholder="(Find|Search) /.test(src))
      problems.push(rel + ': search box outside recruiting');
  }
  const hoops = fs.readFileSync(path.join(root, 'hoops/pages.tsx'), 'utf8');
  if ((hoops.match(/aria-label="Search /g) || []).length > 1)
    problems.push('hoops/pages.tsx: search outside the recruiting board');
  assert.deepEqual(problems, [], 'Search and filters belong to recruiting only');
});

test('the top right holds only the budget, and no single button takes a row of its own', () => {
  const app = fs.readFileSync(path.join(root, 'app.tsx'), 'utf8'),
    a = app.indexOf('const resources: Resource[]'),
    b = app.indexOf('const frame =', a),
    keys = [...app.slice(a, b).matchAll(/key: '([^']+)'/g)].map((m) => m[1]),
    problems = [];
  if (keys.some((k) => k !== 'budget'))
    problems.push('app.tsx: top right holds ' + keys.join(', '));
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const f = path.join(dir, d.name);
      return d.isDirectory() ? walk(f) : f.endsWith('.tsx') ? [f] : [];
    });
  for (const f of walk(root)) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(
      /className="filter-bar">\s*<button[^>]*>[^<]*<\/button>\s*<\/div>/g,
    ))
      problems.push(path.relative(root, f) + ': a row holding one button: ' + m[0].slice(0, 80));
  }
  assert.deepEqual(problems, [], 'Budget alone at the top right; buttons sit in the header');
});

test('offline setup picks mode, universe, and sports before the role-specific second step', () => {
  const setup = fs.readFileSync(path.join(root, 'setup.tsx'), 'utf8'),
    problems = [];
  if (!/\['Setup', pickLabel, 'Review'\]/.test(setup))
    problems.push('setup.tsx: steps are not Setup, School or Conference, Review');
  const names = setup.match(/<Field label="Dynasty name"|>\s*Dynasty name\s*</g) || [];
  if (names.length !== 1)
    problems.push('setup.tsx: the dynasty name is asked ' + names.length + ' times');
  const review = setup.indexOf('className="panel setup-review"');
  if (review < 0 || setup.indexOf('<Field label="Dynasty name"') < review)
    problems.push('setup.tsx: the dynasty name is not on the review');
  const first = setup.indexOf('className="setup-choices"'),
    second = setup.indexOf("step === 1 && secondTab !== 'pick'"),
    alignment = setup.indexOf('<AlignmentFields');
  for (const control of ['<MenuTileGrid page="mode">', '<UniversePicker', '<SportPicker']) {
    const at = setup.indexOf(control, first);
    if (at < first || at >= second) problems.push(control + ' is missing from step one');
  }
  if (first < 0 || second < first || alignment < second || alignment >= review)
    problems.push('setup.tsx: the alignment is not on step two');
  for (const f of ['setup.tsx', 'leagues.tsx', 'calendar.tsx'])
    if (/FootballDivisions|FBS Only/.test(fs.readFileSync(path.join(root, f), 'utf8')))
      problems.push(f + ': football offers a division choice; FCS is always part of it');
  assert.deepEqual(
    problems,
    [],
    'Keep offline setup choices, alignment, and review in their steps',
  );
});

test('team ratings show as dials on the quick view, and rosters live on the school card', () => {
  const grade = fs.readFileSync(path.join(root, 'sport-grade.tsx'), 'utf8'),
    picker = fs.readFileSync(path.join(root, 'school-picker.tsx'), 'utf8'),
    editor = fs.readFileSync(path.join(root, 'universe-editor.tsx'), 'utf8'),
    setup = fs.readFileSync(path.join(root, 'setup.tsx'), 'utf8'),
    problems = [];
  if (!/TeamRatingDials/.test(grade) || !/<SportRatingCards/.test(picker))
    problems.push('the quick view does not show each sport with its rating dials');
  if (/\['Rival'|'Stadium'|'Arena'/.test(setup))
    problems.push(
      'setup.tsx: stadium, arena or rival in the quick view; they belong on the school card',
    );
  if (/\['rosters', 'Rosters'\]|RostersPanel/.test(editor))
    problems.push(
      'universe-editor.tsx: a separate roster directory; rosters open from the school card',
    );
  if (!/<SchoolCard/.test(editor) || !/<SchoolCard/.test(setup))
    problems.push('the universe view and setup must open the full SchoolCard');
  const card = fs.readFileSync(path.join(root, 'school-card.tsx'), 'utf8');
  if (!card.includes('edit={keepRosterEdit ? setSlot : undefined}') || /keepRosterEdit/.test(setup))
    problems.push('school card roster editing must be opt-in and unavailable during setup');
  if (!/editing && !readOnly && \(\s*<SchoolSheet/.test(editor))
    problems.push('a read-only universe should never open an editable school sheet');
  assert.deepEqual(problems, [], 'Dials on the quick view; rosters on the school card');
});

test('every sport column is headed by its mark and name, and nothing says Men', () => {
  const grade = fs.readFileSync(path.join(root, 'sport-grade.tsx'), 'utf8'),
    head = grade.slice(grade.indexOf('export function SportHead'));
  const problems = [];
  if (!/SPORT_LABEL\[sport\]/.test(head.slice(0, 400)))
    problems.push('SportHead shows the mark without the sport name');
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
      const f = path.join(dir, d.name);
      return d.isDirectory() ? walk(f) : /\.(tsx|ts|css)$/.test(f) ? [f] : [];
    });
  for (const f of [...walk(root), ...walk(path.join(__dirname, '../lib/dynasty'))]) {
    const src = fs.readFileSync(f, 'utf8');
    if (/>\s*Men\s*<|['"`]Men['"`]|\bMen[’']s\b/.test(src))
      problems.push(path.relative(path.join(__dirname, '..'), f) + ': says Men');
  }
  assert.deepEqual(problems, [], 'Sports are named with their mark; basketball is just Basketball');
});

test('no text blobs: a card never runs three or more facts together in one line of text', () => {
  // Facts read as a Readout (label and value rows in aligned columns), a list or a table. A line of
  // text that strings three or more facts together with "·" is a blob, whatever element holds it,
  // and so is a list joined with "·".
  const ts = require('typescript'),
    problems = [];
  // the "·" a child adds to the line: its own text, or the most any one branch of an expression
  // can add (a conditional shows one branch, never all of them)
  const dots = (t) => (t.match(/·/g) || []).length;
  const dotsOf = (n, sf) => {
    if (ts.isJsxText(n)) return dots(n.getText(sf));
    if (!ts.isJsxExpression(n) || !n.expression) return 0;
    const walk = (e) => {
      if (ts.isConditionalExpression(e)) return Math.max(walk(e.whenTrue), walk(e.whenFalse));
      if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken)
        return walk(e.left) + walk(e.right);
      if (ts.isBinaryExpression(e)) return Math.max(walk(e.left), walk(e.right));
      if (ts.isParenthesizedExpression(e)) return walk(e.expression);
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return dots(e.text);
      if (ts.isTemplateExpression(e))
        return e.templateSpans.reduce(
          (k, span) => k + walk(span.expression) + dots(span.literal.text),
          dots(e.head.text),
        );
      return 0;
    };
    return walk(n.expression);
  };
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8'),
      sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (n) => {
      // a list joined with "·" is the same blob built at run time (analytics labels aside)
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === 'join' &&
        n.arguments[0] &&
        ts.isStringLiteral(n.arguments[0]) &&
        dots(n.arguments[0].text) &&
        !/^T\.track\(/.test(n.parent?.getText(sf) || '')
      )
        problems.push(
          `${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}: ` +
            n.getText(sf).replace(/\s+/g, ' ').slice(0, 90),
        );
      // a fragment (<>…</>, a note's usual shape) is a line of text just the same
      if (
        (ts.isJsxElement(n) || ts.isJsxFragment(n)) &&
        n.children.reduce((k, c) => k + dotsOf(c, sf), 0) >= 2
      )
        problems.push(
          `${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}: ` +
            n.children
              .map((c) => (ts.isJsxText(c) ? c.getText(sf) : '{}'))
              .join('')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 90),
        );
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(problems, [], 'Split these facts into a Readout, a list or a table');
});

test('the game has no sliders and draws no data as bars', () => {
  // the maintainer (Nov 6): no sliders anywhere. A number set within limits is a Stepper (ui.tsx); data reads
  // as numbers, never as a bar, meter, progress fill or slider track. The live game's shot meter
  // (the maintainer, Nov 17) is the one meter: it times a release, it shows no data.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [re, what] of [
      [/type=["']range["']/, 'a range slider'],
      [/role=["'](meter|progressbar)["']/, 'a meter'],
      [/<(progress|meter)\b/, 'a progress element'],
      [/\bmeter[=:]\s*[{(\w]/, 'a meter prop'],
      [/style=\{\{\s*width:/, 'a bar drawn by width'],
      [/\b(VoteBar|AllocationBar|HeatMeter|BarCell)\b/, 'a bar component'],
    ])
      if (re.test(src)) problems.push(`${file}: ${what}`);
  }
  for (const file of files(root, '.css')) {
    if (file.startsWith('broadcast/')) continue;
    let css = fs.readFileSync(path.join(root, file), 'utf8');
    // The one exception: the live game's shot meter times a person's release over the shooter
    // and never shows data (DESIGN_SYSTEM.md, "No sliders, no bars").
    if (file === 'styles/live-game.css') css = css.replace(/\.shot-meter\b/g, '');
    if (/\[type=['"]?range|slider-thumb|range-thumb/.test(css))
      problems.push(`${file}: slider styles`);
    if (/\.[a-z-]*(meter|-track|progress-bar|allocation-bar|vote-bar)\b/.test(css))
      problems.push(`${file}: a bar or meter class`);
  }
  assert.deepEqual(problems, [], 'Use a Stepper for input and numbers for data, never a bar');
});

test('a row of fields lines up: every control sits in a Field, labels over controls', () => {
  // A row mixing a label over its control with a label beside one (or a bare control) puts the
  // labels at different heights in different fonts. Inside .field-row, every Select, Stepper,
  // SchoolField and input is wrapped in Field (or label.field), and no inline label row appears.
  const problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/<div className="field-row[^"]*">/g)) {
      let depth = 0,
        end = m.index;
      for (const t of src.slice(m.index).matchAll(/<div\b|<\/div>/g)) {
        depth += t[0] === '<div' ? 1 : -1;
        if (!depth) {
          end = m.index + t.index + t[0].length;
          break;
        }
      }
      const block = src.slice(m.index, end),
        line = src.slice(0, m.index).split('\n').length,
        where = file + ':' + line;
      if (/stepper-row|hoops-field/.test(block))
        problems.push(where + ' has a label beside a control');
      const labels = [],
        divs = [];
      let open = 0;
      for (const t of block.matchAll(
        /<Field\b|<\/Field>|<label\b[^>]*?>|<\/label>|<div\b[^>]*?>|<\/div>|<(Select|Stepper|SchoolField|input)\b/g,
      )) {
        const tag = t[0];
        if (tag === '<Field') open++;
        else if (tag === '</Field>') open--;
        else if (tag.startsWith('<label')) {
          const field = /className="field"/.test(tag);
          if (!field) problems.push(where + ' has a bare <label>; use Field');
          labels.push(field);
          if (field) open++;
        } else if (tag === '</label>') {
          if (labels.pop()) open--;
        } else if (tag.startsWith('<div')) {
          const field = /className="field"/.test(tag);
          divs.push(field);
          if (field) open++;
        } else if (tag === '</div>') {
          if (divs.pop()) open--;
        } else if (open <= 0) problems.push(where + ' has a ' + t[1] + ' outside a Field');
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('a hand-built row of fields never comes back: any row of controls is a .field-row', () => {
  // Fields side by side are a .field-row of Fields, where every label shares a line and every
  // box a height. A container of two or more controls whose own class lays them out in a row (a
  // grid with columns, or a flex row) is a hand-built row, and those drift out of line.
  const ts = require('typescript'),
    CONTROLS = new Set(['Field', 'label', 'Select', 'select', 'input', 'SchoolField', 'Stepper']),
    css = files(root, '.css')
      .filter((f) => !exemptCss.has(f) || f === 'styles/controls.css')
      .map((f) => fs.readFileSync(path.join(root, f), 'utf8'))
      .join('\n');
  // the classes a stylesheet lays out as a row: columns in a grid, or a flex row
  const rowClasses = new Set();
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = m[2];
    const row =
      /grid-template-columns:\s*(?!minmax\(0, 1fr\)\s*;)(?!1fr\s*;)[^;]+/.test(body) ||
      (/display:\s*(inline-)?flex/.test(body) && !/flex-direction:\s*column/.test(body));
    if (!row) continue;
    // a class laid out on its own, not one restyled inside some other part
    if (m[1].includes('(')) continue;
    for (const sel of m[1].split(',')) {
      const own = sel.trim().match(/^(?:\.dynasty-app\s+)?\.([a-z0-9-]+)$/);
      if (own) rowClasses.add(own[1]);
    }
  }
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const sf = ts.createSourceFile(
      file,
      fs.readFileSync(path.join(root, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const tagName = (n) =>
      ts.isJsxElement(n)
        ? n.openingElement.tagName.getText(sf)
        : ts.isJsxSelfClosingElement(n)
          ? n.tagName.getText(sf)
          : null;
    const visit = (n) => {
      if (ts.isJsxElement(n) && /^[a-z]/.test(tagName(n))) {
        const cls = n.openingElement.attributes.properties.find(
            (a) => ts.isJsxAttribute(a) && a.name.getText(sf) === 'className',
          ),
          text =
            cls?.initializer && ts.isStringLiteral(cls.initializer) ? cls.initializer.text : '';
        let count = 0;
        for (const c of n.children) {
          if (CONTROLS.has(tagName(c))) count++;
          else if (ts.isJsxExpression(c) && c.expression) {
            const inner = c.expression.getText(sf);
            // a list of controls: a map whose every item is a control
            if (
              /\.map\(\s*(\([^)]*\)|\w+)\s*=>\s*\(?\s*<(Field|label|Select|input|SchoolField|Stepper)\b/.test(
                inner,
              )
            )
              count += 2;
            else if (
              /^[^<]*&&\s*\(?\s*<(Field|label|Select|input|SchoolField|Stepper)\b/.test(inner)
            )
              count++;
          }
        }
        const classes = text.split(/\s+/).filter(Boolean);
        // a filter bar (.filter-bar, the recruit search row) is the one other row of controls:
        // label-less filters at one height, checked in a browser by design-layout
        if (
          count >= 2 &&
          !classes.some((c) => ['field-row', 'filter-bar', 'recruit-search-row'].includes(c)) &&
          classes.some((c) => rowClasses.has(c))
        )
          problems.push(
            `${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} lays ${count} controls out in a hand-built row (.${classes.join('.')}); use a .field-row of Fields`,
          );
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(problems, []);
});

test('a ballot that can’t go out yet says why: no BallotButton greys out on the date alone', () => {
  // A ballot held back by the calendar (the membership window, the offseason review) shows the
  // engine's reason in a StatusFlag beside it; its disabled state never reads the phase itself.
  const ts = require('typescript'),
    problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8'),
      sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    // names the file sets from the phase: `review = w.phase === 'review'`
    const phased = new Set(
      [...src.matchAll(/(\w+)\s*=\s*[\w.!]*phase\s*[!=]==/g)].map((m) => m[1]),
    );
    if (!/<BallotButton\b/.test(src)) continue;
    // a ballot's own button, or a form that hands its disabled state on to one
    const visit = (n) => {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n))
        for (const a of n.attributes.properties)
          if (a.name?.getText(sf) === 'disabled' && a.initializer) {
            const text = a.initializer.getText(sf);
            if (
              /phase/.test(text) ||
              [...phased].some((v) => new RegExp('\\b' + v + '\\b').test(text))
            )
              problems.push(file + ': ' + text);
          }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(problems, []);
});

test('anything the office sends to a vote says so: every vote-bound action is a BallotButton', () => {
  // A commissioner action that goes to the members (office.ts AREA_OF) is sent from a
  // BallotButton, which reads "Send to Vote" with the votes it needs, or "Decide by Executive
  // Decision" when that area is the commissioner's call. No plain button, select or other
  // handler may fire one.
  const ts = require('typescript'),
    office = fs.readFileSync(path.join(__dirname, '../lib/dynasty/office.ts'), 'utf8'),
    table = office.slice(
      office.indexOf('const AREA_OF'),
      office.indexOf('\n};', office.indexOf('const AREA_OF')),
    ),
    voted = new Set([...table.matchAll(/^  (\w+):/gm)].map((m) => m[1]));
  assert.ok(voted.has('commInvite') && voted.has('commSchedule') && voted.has('hoopsConference'));
  // actions of a voted type that never reach a ballot (office.ts AREA_OF returns no area)
  const neverVoted = (type, text) =>
    (type === 'commApplication' && /approve: false/.test(text)) ||
    (type === 'commService' && /on: false/.test(text)) ||
    (type === 'commVotes' && /vote: true/.test(text)) ||
    (type === 'hoopsConference' && !/\b(games|size|site|byes)\b/.test(text));
  const problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/') || file === 'ballot.tsx') continue;
    const src = fs.readFileSync(path.join(root, file), 'utf8'),
      sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    // names a file gives to a whole action: `grant: E.Action = { type: 'commRights', ... }`
    const named = new Map();
    for (const m of src.matchAll(/(\w+)(?::\s*E\.Action)?\s*=\s*\{\s*type:\s*'(\w+)'([^}]*)\}/g))
      named.set(m[1], [m[2], m[3]]);
    const visit = (n) => {
      if (ts.isJsxAttribute(n) && /^on[A-Z]/.test(n.name.getText(sf)) && n.initializer) {
        const el = n.parent.parent,
          tag =
            (ts.isJsxOpeningElement(el) || ts.isJsxSelfClosingElement(el)) &&
            el.tagName.getText(sf);
        if (tag !== 'BallotButton') {
          // the handler's own code: JSX it builds (a sheet's body) is checked where it renders
          let text = n.initializer.getText(sf);
          const strip = (x) => {
            if (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x))
              text = text.replace(x.getText(sf), '');
            else ts.forEachChild(x, strip);
          };
          ts.forEachChild(n.initializer, strip);
          const found = [...text.matchAll(/type:\s*'(\w+)'/g)].map((m) => [m[1], text]);
          for (const m of text.matchAll(/\b(?:run|submit)\((\w+)\)/g))
            if (named.has(m[1])) found.push(named.get(m[1]));
          for (const [type, terms] of found)
            if (voted.has(type) && !neverVoted(type, terms))
              problems.push(
                `${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}: <${tag}> sends ${type} without saying it goes to a vote; use BallotButton`,
              );
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(problems, []);
});

test('an executive decision shows its mood cost on the button that makes it', () => {
  // Deciding alone costs each member against it mood (office.ts ballot). The cost is on the
  // choice itself: BallotButton's executive plate names it from the same constant the engine
  // charges, so the two can't drift.
  const office = fs.readFileSync(path.join(__dirname, '../lib/dynasty/office.ts'), 'utf8'),
    ballot = fs.readFileSync(path.join(root, 'ballot.tsx'), 'utf8');
  assert.match(office, /for \(const n of t\.no\) bump\(c, n, -EXECUTIVE_MOOD_COST\)/);
  assert.match(ballot, /O\.EXECUTIVE_MOOD_COST/);
  assert.doesNotMatch(ballot, /Members Remember It/);
});

// Where a piece of JSX ends up on screen. Each node is followed up its JSX to the nearest card; one
// that is a component's own content is followed to every place that component is used, and one a
// helper builds to every place the helper is called. `judge(kind, name)` settles each stop:
// kind 'card' (a Section, Sheet, Confirm or card class) or 'prop' (handed to a component as a
// prop); it answers true (placed well), false (a problem) or undefined (keep going up).
function jsxPlacements() {
  const ts = require('typescript'),
    cards = cardClasses(),
    CONTAINERS = new Set(['Section', 'Sheet', 'Confirm', 'Overlay']),
    sources = new Map(),
    uses = new Map(); // 'file#Component' -> [{ file, n }]
  const tagOf = (n) =>
    ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null;
  const line = (sf, n) =>
    `${sf.fileName}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    sources.set(
      file,
      ts.createSourceFile(
        file,
        fs.readFileSync(path.join(root, file), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      ),
    );
  }
  // where each name a file renders is defined: the file itself, or the file it imports it from
  const origin = new Map();
  for (const [file, sf] of sources) {
    const names = new Map();
    for (const st of sf.statements) {
      if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name)
        names.set(st.name.text, file);
      if (ts.isVariableStatement(st))
        for (const d of st.declarationList.declarations) names.set(d.name.getText(sf), file);
      if (ts.isImportDeclaration(st) && st.importClause && /^\./.test(st.moduleSpecifier.text)) {
        const target = path
          .normalize(path.join(path.dirname(file), st.moduleSpecifier.text))
          .replace(/\\/g, '/');
        const from = [target + '.tsx', target + '/index.tsx'].find((f) => sources.has(f));
        if (!from) continue;
        const c = st.importClause;
        if (c.name) names.set(c.name.text, from + '#default');
        if (c.namedBindings && ts.isNamedImports(c.namedBindings))
          for (const b of c.namedBindings.elements)
            names.set(b.name.text, from + '#' + (b.propertyName || b.name).text);
      }
    }
    origin.set(file, names);
  }
  const keyOf = (file, name) => {
    const at = origin.get(file).get(name);
    if (!at) return null;
    if (!at.includes('#')) return at + '#' + name;
    const [f, n] = at.split('#');
    if (n !== 'default') return keyOf(f, n) || at;
    const sf = sources.get(f),
      d = sf.statements.find(
        (s) =>
          ts.isFunctionDeclaration(s) &&
          s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword),
      );
    return d?.name ? f + '#' + d.name.text : at;
  };
  for (const [file, sf] of sources) {
    const visit = (n) => {
      const o = tagOf(n);
      if (o && /^[A-Z]/.test(o.tagName.getText(sf))) {
        const k = keyOf(file, o.tagName.getText(sf));
        if (k) (uses.get(k) ?? uses.set(k, []).get(k)).push({ file, n });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  const isCard = (o, sf) => {
    if (CONTAINERS.has(o.tagName.getText(sf))) return true;
    const a = o.attributes.properties.find((p) => p.name && p.name.getText(sf) === 'className');
    return (
      !!a &&
      (a.getText(sf).match(/[a-z][a-z0-9-]+/g) || []).some(
        (c) => cards.has(c) || /(^|-)card$/.test(c),
      )
    );
  };
  const fnName = (p, sf) =>
    ts.isFunctionDeclaration(p) && p.name
      ? p.name.text
      : (ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent)
        ? p.parent.name.getText(sf)
        : null;
  // every way this node reaches the screen without a card around it
  const loose = (n, file, seen, judge) => {
    const sf = sources.get(file);
    for (let p = n.parent; p; p = p.parent) {
      let stop;
      if (ts.isJsxElement(p) && isCard(p.openingElement, sf))
        stop = ['card', p.openingElement.tagName.getText(sf)];
      else if (ts.isJsxAttribute(p) || ts.isPropertyAssignment(p))
        stop = ['prop', p.name.getText(sf)];
      else if (ts.isArrayLiteralExpression(p)) stop = ['prop', '[]'];
      if (stop) {
        const verdict = judge(...stop);
        if (verdict === true) return [];
        if (verdict === false) return [`a ${stop[0]} (${stop[1]}) at ${line(sf, p)}`];
      }
      const name = fnName(p, sf);
      if (!name) continue;
      const key = file + '#' + name;
      if (seen.has(key)) return [];
      seen = new Set(seen).add(key);
      if (/^[A-Z]/.test(name)) {
        const at = uses.get(key) || [];
        if (!at.length) return [`the ${name} screen itself`];
        return at.flatMap((u) =>
          loose(u.n, u.file, seen, judge).map(
            (x) => `${x} > ${name} (${line(sources.get(u.file), u.n)})`,
          ),
        );
      }
      // a helper: wherever it is called or handed on
      const refs = [];
      const find = (m) => {
        if (ts.isIdentifier(m) && m.text === name && m.parent !== p.parent && m.parent !== p)
          refs.push(m);
        ts.forEachChild(m, find);
      };
      find(sf);
      return refs.flatMap((r) => loose(r, file, seen, judge));
    }
    return ['the file itself'];
  };
  return { ts, sources, tagOf, line, loose };
}

test('a readout never floats on a screen: it sits in a card, a sheet or a confirm', () => {
  // A Readout is a card's content (DESIGN_SYSTEM.md, Readout). Loose on the page background it
  // reads as stray text. Content handed to another component as a prop (a sheet's body, a tab
  // list) is that component's to place.
  const { ts, sources, tagOf, line, loose } = jsxPlacements(),
    judge = () => true;
  const problems = [];
  for (const [file, sf] of sources) {
    if (file === 'ui.tsx') continue;
    const visit = (n) => {
      const o = tagOf(n);
      if (o && o.tagName.getText(sf) === 'Readout')
        for (const x of new Set(loose(n, file, new Set(), judge)))
          problems.push(`${line(sf, n)}: loose in ${x}`);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(problems, [], 'Put the Readout in a Section (or the card it belongs to)');
});

test('a readout row is one fact: no "·" joins two inside it', () => {
  // A label, value or note that strings facts together with "·" is a text blob in a readout's
  // clothing. Each fact gets its own row.
  const ts = require('typescript'),
    problems = [];
  for (const file of files(root, '.tsx')) {
    if (file.startsWith('broadcast/')) continue;
    const sf = ts.createSourceFile(
      file,
      fs.readFileSync(path.join(root, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const at = (n) => `${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    const visit = (n) => {
      // <ReadoutRow label= value= note=>
      if (
        ts.isJsxAttribute(n) &&
        n.initializer &&
        ['label', 'value', 'note'].includes(n.name.getText(sf)) &&
        n.parent.parent.tagName?.getText(sf) === 'ReadoutRow' &&
        n.initializer.getText(sf).includes('·')
      )
        problems.push(`${at(n)}: ${n.name.getText(sf)}`);
      // <Readout items={[{ label, value, note }]}>
      if (
        ts.isPropertyAssignment(n) &&
        ['label', 'value', 'note'].includes(n.name.getText(sf)) &&
        n.initializer.getText(sf).includes('·')
      ) {
        let p = n.parent;
        while (p && !ts.isJsxAttribute(p) && !ts.isSourceFile(p)) p = p.parent;
        if (
          p &&
          ts.isJsxAttribute(p) &&
          p.name.getText(sf) === 'items' &&
          p.parent.parent.tagName?.getText(sf) === 'Readout'
        )
          problems.push(`${at(n)}: item ${n.name.getText(sf)}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(problems, [], 'Give each fact its own readout row');
});

test('a single button never takes a row of its own', () => {
  // the maintainer (Nov 7): one button alone on a row wastes the row. A card's button sits in its header
  // (Section `actions`), a form's button ends its row of fields (`.field-row`), and a detail
  // panel's or sheet's button goes in `PanelActions`. The one row a lone button may fill is a
  // sheet's footer: the last `.action-row` of a sheet's body, which overlay.css pins there.
  const { ts, sources, tagOf, line, loose } = jsxPlacements(),
    SHEETS = new Set(['Sheet', 'Confirm', 'Overlay']),
    judge = (kind, name) =>
      kind === 'card' ? SHEETS.has(name) : name === 'body' || name === 'children' ? true : false,
    problems = [];
  for (const [file, sf] of sources) {
    if (file === 'ui.tsx' || file.startsWith('broadcast/')) continue;
    const visit = (n) => {
      const o = tagOf(n);
      if (o && ts.isJsxElement(n)) {
        const cls = o.attributes.properties.find(
          (a) => a.name && a.name.getText(sf) === 'className',
        );
        const kids = n.children.filter((k) => !(ts.isJsxText(k) && !k.getText(sf).trim()));
        // one control, not a slot handed in from outside ({actions})
        if (
          cls &&
          /["'`\s]action-row["'`\s]/.test(cls.getText(sf)) &&
          kids.length === 1 &&
          !(ts.isJsxExpression(kids[0]) && ts.isIdentifier(kids[0].expression))
        )
          for (const x of new Set(loose(n, file, new Set(), judge)))
            problems.push(`${line(sf, n)}: alone in ${x}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  assert.deepEqual(
    problems,
    [],
    'Put the button in its card header, its field row or PanelActions',
  );
});

test('every bracket is the one BracketBoard, drawn like a TV bracket, and simming one runs the calendar', () => {
  // the maintainer (Nov 9): the playoff and tournament screens were lists of matchup cards. Every bracket is
  // the one board: seeded team bars in school colors with logos and scores, lines between rounds,
  // round dates, the champion's pennant and trophy. Sim To plays the calendar, every sport.
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const board = read('bracket-board.tsx'),
    css = read('styles/bracket-board.css'),
    problems = [];
  for (const [re, what] of [
    [/teamStyle\(slot\.name\)/, 'team bars wear the school colors'],
    [/<SchoolLogo name=\{slot\.name\}/, 'team bars carry the logo'],
    [/className="bb-seed"/, 'team bars carry the seed'],
    [/className="bb-score"/, 'team bars carry the score'],
    [/bb-link/, 'lines carry winners on'],
    [/r\.date/, 'rounds show their date'],
    [/MomentDrawing/, 'the champion stands over the trophy'],
    [/bb-pennant/, 'the champion gets a pennant'],
    [/askConfirm\(/, 'the first sim across sports warns'],
    [/type: 'simulateTo'/, 'Sim To runs the calendar action'],
  ])
    if (!re.test(board)) problems.push('bracket-board.tsx: ' + what);
  for (const cls of ['.bb-name', '.bb-link', '.bb-pennant', '.bb-round-head'])
    if (!css.includes(cls)) problems.push('bracket-board.css: no ' + cls);
  for (const f of ['playoff-center.tsx', 'fcs-playoff.tsx', 'hoops/common.tsx'])
    if (!read(f).includes('<BracketBoard')) problems.push(f + ': draws its bracket by hand');
  // the old hand-built brackets never come back
  for (const file of screens)
    if (/native-full-bracket|hoops-bracket|hoops-matchup/.test(read(file)))
      problems.push(file + ': a hand-built bracket');
  // the bracket full screen: a moment for everyone at the field and the champion, opened from
  // Home and from every board
  const stage = read('bracket-stage.tsx'),
    moments = fs.readFileSync(path.join(__dirname, '../lib/dynasty/moments.ts'), 'utf8');
  if (!/<BracketBoard/.test(stage) || !/<NcaaBracket/.test(stage))
    problems.push('bracket-stage.tsx: the full screen draws the board');
  if (!/m\.bracket[\s\S]*?<BracketStage/.test(read('showcase.tsx')))
    problems.push('showcase.tsx: bracket moments play full screen');
  if (
    !/function bracketMoments/.test(moments) ||
    (moments.match(/bracketMoments\(before/g) || []).length < 4
  )
    problems.push('moments.ts: bracket moments for every player, AD and commissioner');
  for (const f of ['college-season.tsx', 'commissioner.tsx', 'hoops/pages.tsx'])
    if (!read(f).includes('Full-Screen Bracket')) problems.push(f + ': Home opens the full screen');
  for (const f of ['playoff-center.tsx', 'fcs-playoff.tsx', 'hoops/pages.tsx'])
    if (!/expand=\{\(\) => openBracketStage/.test(read(f)))
      problems.push(f + ': the board opens the full screen');
  if (/simulateRound/.test(read('college-season.tsx')))
    problems.push('college-season.tsx: Home sims the playoff on the calendar');
  // the full screen shows the whole bracket at every field size: scaled to fit, never scrolled
  if ((stage.match(/\bfit\b/g) || []).length < 2)
    problems.push('bracket-stage.tsx: both sports draw the board with fit');
  // by the board's height and by its width, with the columns widened to fill it
  if (
    !/el\.clientHeight \/ h/.test(board) ||
    !/el\.clientWidth \/ \(w \+ columns \* gain\)/.test(board)
  )
    problems.push('bracket-board.tsx: fit scales the whole bracket to its board');
  // on a page, a bracket only a little too wide is drawn whole rather than cut at its pennant
  if (!/PAGE_SHRINK/.test(board) || !/whole >= PAGE_SHRINK/.test(board))
    problems.push('bracket-board.tsx: a page bracket that nearly fits is drawn whole');
  if (!/\.bracket-board\.fit \.bb-scroll \{[^}]*overflow: hidden/.test(css))
    problems.push('bracket-board.css: a fitted board never scrolls');
  // generic but familiar names, never the real trademarks
  const TM =
    /NCAA [Tt]ournament|First Four|Sweet 16|Elite Eight|Final Four|Selection Sunday|College Football Playoff/;
  for (const file of [
    ...files(root, '.tsx'),
    ...files(path.join(__dirname, '../lib/dynasty'), '.ts'),
  ])
    if (TM.test(read(file))) problems.push(file + ': a trademarked postseason name');
  const cal = fs.readFileSync(path.join(__dirname, '../lib/dynasty/calendar.ts'), 'utf8');
  if (!/export function simulateTo[\s\S]*?advanceCalendar\(w, 'week'\)/.test(cal))
    problems.push('calendar.ts: simulateTo must step the calendar');
  assert.deepEqual(problems, []);
});

test('headlines are a news wall led by school logo plates, never a plain list', () => {
  // the maintainer (Nov 9): "is that really how headline news looks? can we make that more gamified."
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const hub = read('home-hub.tsx'),
    css = read('styles/home-hub.css'),
    problems = [];
  if (!/<SchoolLogo/.test(hub.slice(hub.indexOf('export function HubNews'))))
    problems.push('home-hub.tsx: each headline carries its school logo');
  if (!/'lead'/.test(hub)) problems.push('home-hub.tsx: the top story leads the wall');
  for (const cls of ['.hub-news-plate', '.hub-news li.lead'])
    if (!css.includes(cls)) problems.push('home-hub.css: no ' + cls);
  // every news wall finds the school each headline is about
  for (const f of ['home-page.tsx', 'commissioner.tsx', 'hoops/pages.tsx']) {
    const src = read(f);
    for (const m of src.matchAll(/<HubNews[\s\S]*?\/>/g))
      if (!/schools=|lead=\{false\}/.test(m[0]))
        problems.push(f + ': a headline list with no schools');
  }
  assert.deepEqual(problems, []);
});

test('words never break in the middle', () => {
  // the maintainer, Nov 10: a readout note squeezed into a narrow column broke "cover it" into "cov / er it".
  // `anywhere` and `break-all` let a column shrink below its longest word, so text splits inside
  // words; `break-word` only splits a word too long for any line.
  const problems = [];
  for (const file of files(root, '.css')) {
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    css.split('\n').forEach((line, i) => {
      if (/overflow-wrap:\s*anywhere|word-break:\s*break-(all|word)/.test(line))
        problems.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (/overflowWrap:\s*'anywhere'|wordBreak:\s*'break-all'/.test(src)) problems.push(file);
  }
  assert.deepEqual(problems, [], 'Wrap text between words: use overflow-wrap: break-word');
});

test('no notice rows: errors and results open a Notice or a moment, never a line of text', () => {
  // the maintainer, Nov 10: a vote result shown as a red text row across the top of the screen. Errors,
  // results and confirmations are a Notice, a NoticeCard, a StatusFlag or a big moment.
  const problems = [];
  // no banner, toast or error-text styles in any stylesheet
  for (const file of files(root, '.css')) {
    const css = fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/\.(error-banner|toast|error-text|decision-error)\b/g))
      problems.push(`${file}: .${m[1]}`);
  }
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    const line = (i) => src.slice(0, i).split('\n').length;
    // a text element announced as an alert is a notice row
    for (const m of src.matchAll(/<(p|span|div)\b[^>]*role="alert"/g))
      problems.push(`${file}:${line(m.index)}: <${m[1]} role="alert">`);
    for (const m of src.matchAll(
      /className="[^"]*\b(error-banner|toast|error-text|decision-error|error)\b[^"]*"/g,
    ))
      problems.push(`${file}:${line(m.index)}: className ${m[1]}`);
    // an error held in state is shown as a Notice, never as text: `{error && <p>{error}</p>}`
    for (const m of src.matchAll(
      /\{(\w*[eE]rror|problem)\s*&&\s*\(?\s*<(p|span|div)\b[^>]*>\s*\{\1\}/g,
    ))
      problems.push(`${file}:${line(m.index)}: {${m[1]}} as a line of text`);
  }
  // the one app error and the one passing confirmation are the overlay's Notice and NoticeCard
  const app = fs.readFileSync(path.join(root, 'app.tsx'), 'utf8');
  assert.match(app, /<Notice\b[^>]*message=\{error\}/);
  assert.match(app, /<NoticeCard>\{notice\}<\/NoticeCard>/);
  // a member vote's result is its own moment, with the tally, the stamp and both sides
  const moments = fs.readFileSync(path.join(__dirname, '../lib/dynasty/moments.ts'), 'utf8');
  assert.match(moments, /\.\.\.voteMoment\(before, after\)/);
  const show = fs.readFileSync(path.join(root, 'showcase.tsx'), 'utf8');
  assert.match(show, /vote-stamp/);
  assert.match(show, /<VoteLists vote=\{m\.vote\}/);
  assert.deepEqual(problems, [], 'Show errors and results as a Notice, a StatusFlag or a moment');
});

test('a pick grid is game pieces: every pick is a PickCard', () => {
  // the maintainer, Nov 10: bowl tie-ins drawn as plain buttons with a name and small text were "boring".
  const problems = [];
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of src.matchAll(/className="([a-z-]+-picks)"[^>]*>([\s\S]*?)<\/div>/g))
      if (/<button\b/.test(m[2]) || !/<PickCard\b/.test(m[2]))
        problems.push(`${file}: .${m[1]} holds a plain button`);
  }
  const ui = fs.readFileSync(path.join(root, 'ui.tsx'), 'utf8');
  for (const part of ['pick-card-mark', 'pick-card-name', 'pick-card-value', 'Lock'])
    assert.ok(ui.includes(part), 'PickCard draws ' + part);
  assert.deepEqual(problems, [], 'A pick from a grid of real things is a PickCard (ui.tsx)');
});

test('offers show to the dollar, and money is named as its two pools', () => {
  const problems = [];
  for (const f of ['recruiting.tsx', 'hoops/recruit.tsx', 'hoops/pages.tsx']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of src.matchAll(
      /(?<!'~' \+ )\b(?:E\.money|PRO\.money|usd)\((?:mine|offer\??|o|summary\.offer)\.amount/g,
    ))
      problems.push(f + ': rounded offer amount ' + m[0]);
  }
  const visits = fs.readFileSync(path.join(root, '../../lib/dynasty/visits.ts'), 'utf8');
  if (!/exactMoney\(s\.needed\)/.test(visits))
    problems.push('visits.ts: the amount to pass the leader is rounded');
  const app = fs.readFileSync(path.join(root, 'app.tsx'), 'utf8');
  if (/label: 'Budget'/.test(app))
    problems.push('app.tsx: the top right says Budget, not Player Budget');
  const program = fs.readFileSync(path.join(root, '../../lib/dynasty/program.ts'), 'utf8');
  if (/in reserve|Your reserve/.test(program))
    problems.push('program.ts: school funds called a reserve');
  assert.deepEqual(problems, []);
});

test('a row’s buttons never cover table data: nothing pins or floats them over the row', () => {
  // the maintainer, Nov 10: buttons pinned to the right edge of a phone table hid Pos, Stars, Rating and
  // Offer. A row's buttons sit in their own cell and shrink to a mark on a phone (RowAction).
  const problems = [];
  for (const file of files(root, '.css')) {
    const css = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      if (
        /row-actions|row-action-/.test(m[1]) &&
        /position:\s*(sticky|absolute|fixed)|z-index|(^|[^-])inset:|margin[^:]*:\s*-/.test(m[2])
      )
        problems.push(file + ': ' + m[1].trim());
  }
  for (const file of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (/className="row-actions"[^>]*style=\{\{[^}]*position/.test(src))
      problems.push(file + ': inline position on a row-actions cell');
  }
  assert.deepEqual(problems, []);
});

test('Home combines weekly tasks and advancing in every sport and role', () => {
  for (const file of ['home-page.tsx', 'hoops/pages.tsx', 'commissioner.tsx']) {
    const screen = fs.readFileSync(path.join(root, file), 'utf8');
    const panels = [...screen.matchAll(/<WeekPanel\b[\s\S]*?<\/WeekPanel>/g)];
    assert.equal(panels.length, 1, file);
    assert.match(panels[0][0], /<CalendarAdvance\b/, file);
    assert.doesNotMatch(screen.replace(panels[0][0], ''), /<CalendarAdvance\b|<AdvanceBar\b/, file);
  }
});

test('advancing shows a checklist, never a review-your-decisions line', () => {
  // the maintainer, Nov 10: the offseason advance said only "Review your decisions", with no checklist.
  const problems = [];
  for (const f of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    if (/Review your decisions/i.test(src)) problems.push(f + ': a review-your-decisions line');
  }
  for (const f of ['home-page.tsx', 'calendar.tsx']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    if (!/<AdvanceChecklist\b/.test(src))
      problems.push(f + ': its advance bar has no AdvanceChecklist');
  }
  const app = fs.readFileSync(path.join(root, 'app.tsx'), 'utf8');
  if (!/votesWaiting\(current\)/.test(app))
    problems.push('app.tsx: advancing never stops for an uncast conference vote');
  assert.deepEqual(problems, []);
});

test('a champion without a title game always names its tiebreaker, in both sports', () => {
  // the maintainer, Nov 10: three teams finished 8–0 and the title was awarded with no tiebreaker stated.
  const problems = [],
    read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  if (!/Won By/.test(read('season-archive.tsx')))
    problems.push('season-archive.tsx: the champions table has no Won By column');
  if (!/<Tiebreak\b/.test(read('world-page.tsx')))
    problems.push('world-page.tsx: football standings show no Tiebreaker readout');
  if (!/leaderTiebreak\(/.test(read('hoops/pages.tsx')))
    problems.push('hoops/pages.tsx: basketball standings show no Tiebreaker readout');
  const engine = fs.readFileSync(path.join(root, '../../lib/dynasty/engine.ts'), 'utf8');
  if (!/titleWonBy\(/.test(engine))
    problems.push('engine.ts: the title headline names no tiebreaker');
  assert.deepEqual(problems, []);
});

test('every vote card says when it is decided, and a proposer can call the committee vote', () => {
  // the maintainer, Nov 11: a proposal sat "live" all season and was decided silently after it ended.
  for (const f of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    if (!src.includes('vote-card-head')) continue;
    assert.match(src, /\b(meetingDate|voteDate)\(/, f + ': a vote card with no vote date');
  }
  const era = fs.readFileSync(path.join(root, 'era.tsx'), 'utf8');
  assert.match(era, /type: 'commCallVote'/, 'the committee card has Call the Vote');
});

test('a treasury reconciles: its ledger runs from the opening balance, dated, to the balance now', () => {
  // the maintainer, Nov 11: the treasury jumped at the settlement with no itemized view to reconcile it.
  const src = fs.readFileSync(path.join(root, 'support.tsx'), 'utf8'),
    ledger = src.slice(src.indexOf('function TreasuryBooks'), src.indexOf('export function'));
  assert.match(ledger, /O\.ledger\(/, 'the ledger comes from office.ledger');
  for (const part of ['Opening Balance', 'bookedOn(r)', '<th className="num">Balance</th>'])
    assert.ok(ledger.includes(part), 'the treasury ledger shows ' + part);
});

test('a to-do never leads to a dead end: the TV renewal opens the real vote', () => {
  // the maintainer, Nov 11: the to-do said "Prepare a TV renewal" while the TV page showed only disabled
  // vote buttons; the real vote was on World → Votes with nothing pointing there.
  const problems = [],
    read = (f) => fs.readFileSync(f, 'utf8'),
    program = read(path.join(__dirname, '../lib/dynasty/program.ts')),
    media = read(path.join(root, 'media.tsx'));
  if (/Prepare a TV renewal/.test(program))
    problems.push('program.ts: a TV renewal to-do with nothing the player can do');
  if (!/openTvBallot\(/.test(program) || !/section: 'votes'/.test(program))
    problems.push('program.ts: the TV deal before the members does not send the player to Votes');
  if (!/onVotes/.test(media))
    problems.push('media.tsx: the TV page does not lead to the deal before the members');
  if (/disabled=\{[^}]*!agenda/.test(media))
    problems.push('media.tsx: a vote button shown disabled to a player who cannot propose');
  assert.deepEqual(problems, []);
});

test('View Class opens your signed class, in both sports', () => {
  // a signing day's View Class opened basketball's Players list on whatever list was last open
  // (All Players); both sports must open the Players list on Your Class
  const read = (f) => fs.readFileSync(f, 'utf8'),
    app = read(path.join(root, 'app.tsx')),
    pages = read(path.join(root, 'hoops/pages.tsx')),
    view = app.slice(
      app.indexOf('viewClass={'),
      app.indexOf("setView('recruiting')", app.indexOf('viewClass={')),
    ),
    problems = [];
  if (!/setHoopsRecruitScope\('signed'\)/.test(view))
    problems.push('app.tsx: basketball View Class does not ask for Your Class');
  if (!/setRecruitingFocus\('signed'\)/.test(view))
    problems.push('app.tsx: football View Class does not ask for Your Class');
  if (!/recruitingFocus === 'signed'/.test(app))
    problems.push('app.tsx: football recruiting does not open on the asked-for list');
  if (!/initialScope=\{recruitScope\}/.test(app))
    problems.push('app.tsx: the asked-for list never reaches basketball recruiting');
  if (!/setScope\(p\.initialScope\)/.test(pages))
    problems.push('hoops/pages.tsx: basketball recruiting ignores the asked-for list');
  assert.deepEqual(problems, []);
});

test('a basketball to-do opens the tab it names: pitching players opens the pitches', () => {
  // the maintainer, Nov 11: the basketball "Pitch Players to Stay" to-do opened Team on whatever tab was
  // last open (Staff), so the pitch screen was never found.
  const read = (f) => fs.readFileSync(f, 'utf8'),
    pages = read(path.join(root, 'hoops/pages.tsx')),
    hoops = read(path.join(__dirname, '../lib/dynasty/hoops/index.ts')),
    program = read(path.join(__dirname, '../lib/dynasty/program.ts')),
    problems = [];
  if (!/retention: 'retention'/.test(hoops))
    problems.push('hoops/index.ts: the retention stage does not name the pitch tab');
  if (/section: 'team'/.test(hoops))
    problems.push('hoops/index.ts: a decision that opens Team without naming its tab');
  if (!/teamTabs\.has\(d\.section\)\s*\?\s*d\.section/.test(program))
    problems.push('program.ts: a basketball Team decision loses its tab on the way to the screen');
  for (const m of pages.matchAll(/p\.go\(([^)]*'team'[^)]*)\)/g))
    if (!/TEAM_TAB\[/.test(m[1]) && !/'team', '/.test(m[1]))
      problems.push('hoops/pages.tsx: a Team link with no tab: ' + m[1]);
  assert.deepEqual(problems, []);
});

test('what an offer is checked against shows in exact dollars, in both sports', () => {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8'),
    football = read('recruiting.tsx'),
    hoops = read('hoops/pages.tsx'),
    problems = [];
  for (const [f, src] of [
    ['recruiting.tsx', football],
    ['hoops/pages.tsx', hoops],
  ]) {
    if (!/label="Left for This Offer"/.test(src))
      problems.push(f + ': the offer form does not show the room left for this offer');
    if (/(usd|E\.money)\((exposure|x)\.(total|room)\)/.test(src))
      problems.push(f + ': open offers or their room shown rounded');
  }
  if (!/E\.offerRoom\(/.test(football)) problems.push('recruiting.tsx: room not from offerRoom');
  if (!/RC\.offerRoom\(/.test(hoops)) problems.push('hoops/pages.tsx: room not from offerRoom');
  assert.deepEqual(problems, []);
});

test('what matters to a player reads as words, never bare numbers', () => {
  const src = fs.readFileSync(path.join(root, 'hoops/recruit.tsx'), 'utf8');
  assert.match(src, /RC\.prefLevel\(/);
  assert.doesNotMatch(src, /Math\.round\(x\.prefs\[/);
});

test('approving a list is one step: no screen sends its actions one at a time', () => {
  // the maintainer, Nov 11: "Approve Staff Picks · 32" ticked down one pick at a time for 20-40 seconds.
  const problems = [];
  for (const f of files(root, '.tsx')) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    if (/for\s*\([^)]*\)\s*\{?\s*await\s+(run|approve)\(/.test(src))
      problems.push(f + ': a loop of actions instead of one action for the list');
  }
  assert.deepEqual(problems, []);
});

test('a class recap names a school only for a recruit who went elsewhere', () => {
  // Every row of a class recap read "Alabama" for Alabama's own player: the player's school is
  // never repeated on their own rows (showcase.tsx, SigningDay's Decisions list).
  const src = fs.readFileSync(path.join(root, 'showcase.tsx'), 'utf8'),
    list = src.slice(src.indexOf('<GraphicList title="Decisions">'));
  const decisions = list.slice(0, list.indexOf('</GraphicList>'));
  const names = [...decisions.matchAll(/(.{0,40})<SchoolName\b/g)].map((m) => m[1]);
  assert.ok(names.length, 'the Decisions list names schools somewhere');
  for (const before of names)
    assert.match(before, /outcome === 'missed' &&\s*$/, 'only a recruit who went elsewhere');
});

test('basketball Home’s links open basketball: its screens hand every link their own sport', () => {
  const app = fs.readFileSync(path.join(root, 'app.tsx'), 'utf8'),
    screens = app.slice(
      app.indexOf('<HoopsScreens'),
      app.indexOf('/>', app.indexOf('<HoopsScreens')),
    );
  // a link with no sport of its own falls back to the basketball sport on screen, never football
  assert.match(
    screens,
    /go=\{\(destination, section, to\) =>\s*homeGo\(destination, section, to \?\? hoopsSport\)/,
  );
  assert.doesNotMatch(screens, /go=\{homeGo\}/);
});

test('a weighted vote shows each seat’s weight, never a head count', () => {
  // A committee vote counts each seat by its weight. The vote card's tiles and the moment's rows
  // carry each seat's share; the moment's bands name the side alone (the hero holds the totals),
  // and the Committee Weights table shows what a weight is made of, as columns.
  const show = fs.readFileSync(path.join(root, 'showcase.tsx'), 'utf8'),
    era = fs.readFileSync(path.join(root, 'era.tsx'), 'utf8');
  assert.match(show, /vote\.committee\.shares\[n\]/);
  assert.match(show, /title=\{vote\.committee \? title : title \+ ' · ' \+ list\.length\}/);
  assert.match(era, /share: weights\[id\]/);
  assert.match(era, /\$\{v\.share\}%/);
  assert.match(era, /<Section title="Committee Weights">/);
  for (const col of ['Strength', 'TV Money', 'Weight'])
    assert.match(era, new RegExp(`head\\('${col}'`));
});

test('a vote plate leads with the yes count today, then the yes votes needed', () => {
  // "13 of 17 Needed" reads as a tally of 13 in favor: the plate leads with today's count
  const ballot = fs.readFileSync(path.join(root, 'ballot.tsx'), 'utf8');
  assert.match(ballot, /<b>\{`\$\{t\.yes\.length\} Yes`\}<\/b>/);
  assert.match(ballot, /<small>\{`\$\{t\.need\} Yes Needed`\}<\/small>/);
  assert.doesNotMatch(ballot, /\$\{t\.need\} of \$\{/);
});

test('a ballot’s committee places and points move with it, and a committee ranking shows the points that order it', () => {
  const fb = fs.readFileSync(path.join(root, 'committee-ballot.tsx'), 'utf8'),
    hoops = fs.readFileSync(path.join(root, 'hoops/ballot.tsx'), 'utf8'),
    season = fs.readFileSync(path.join(root, 'college-season.tsx'), 'utf8');
  assert.match(fb, /SEL\.ballotRoom\(w, SEL\.ballotWeek\(w\), list\)/);
  assert.match(hoops, /HOA\.committeeRoom\(w, s, list\)/);
  for (const src of [fb, hoops]) {
    assert.match(src, /<th className="num">Committee<\/th>/);
    assert.match(src, /<th className="num">Points<\/th>/);
  }
  assert.doesNotMatch(season, /Resume score/);
});

test('facts in a table wrap inside their cell instead of running off the edge', () => {
  const dense = fs.readFileSync(
    path.join(__dirname, '../components/dynasty/styles/dense-tables.css'),
    'utf8',
  );
  assert.match(dense, /\.dense-table td \.fact\s*\{[^}]*white-space:\s*normal/);
  // the fan history keeps its answer (Why) on a phone: the supporting numbers drop
  const tree = fs.readFileSync(
    path.join(__dirname, '../components/dynasty/school-tree.tsx'),
    'utf8',
  );
  for (const h of ['Record', 'Expected', 'Score'])
    assert.ok(tree.includes(`<th className="num col-wide">${h}</th>`), h + ' drops on a phone');
});

test('the Calendar opens on today’s month', () => {
  // the month on screen is screen state that starts at today; nothing remembers an earlier month
  const src = fs.readFileSync(path.join(root, 'calendar.tsx'), 'utf8'),
    page = src.match(/\[page, setPage\] = (\w+)\(([^)]*)\)/);
  assert.ok(page, 'the Calendar keeps its month in page state');
  assert.equal(page[1], 'useState', 'the month is never remembered between visits');
  assert.equal(page[2].trim(), 'current', "the month starts at today's");
});

test('every prospect shows his rating through ProspectRating', () => {
  const src = fs.readFileSync(path.join(root, 'recruiting.tsx'), 'utf8');
  assert.match(src, /function ProspectRating/, 'one component shows a prospect rating');
  assert.ok(
    (src.match(/<ProspectRating /g) || []).length >= 3,
    'row card, table and profile use it',
  );
  const outside = src.replace(/function ProspectRating[\s\S]*?\n}\n/, '');
  assert.doesNotMatch(
    outside,
    /formatRating\(p\.rating\)/,
    'no prospect rating is formatted by hand',
  );
});
