// node scripts/campus-sample/render.cjs <out dir> [dpr] [shot,shot]
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const esbuild = require(require.resolve('esbuild', { paths: [path.join(__dirname, '../../node_modules/.pnpm/esbuild@0.27.3/node_modules')] }));

(async () => {
  const out = path.resolve(process.argv[2] || 'campus-out');
  const dpr = Number(process.argv[3] || 1);
  const only = process.argv[4] ? process.argv[4].split(',') : null;
  fs.mkdirSync(out, { recursive: true });
  const school = JSON.parse(fs.readFileSync(process.env.SCHOOL_JSON, 'utf8'));
  const res = await esbuild.build({
    entryPoints: [path.join(__dirname, 'main.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    nodePaths: [path.join(__dirname, '../../node_modules')],
  });
  const js = res.outputFiles[0].text;
  const html = `<!doctype html><html><head><style>html,body{margin:0;background:#000;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style></head><body><canvas id="c"></canvas><script>window.__school=${JSON.stringify(school)};</script><script>${js}</script></body></html>`;
  const file = path.join(out, 'index.html');
  fs.writeFileSync(file, html);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => console.log('page:', m.text()));
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto('file://' + file + '?dpr=' + dpr);
  await page.evaluate(() => window.__ready);
  const shots = only || ['campus', 'stadium', 'inside', 'construction', 'arena', 'buildings', 'court'];
  for (const s of shots) {
    const t = Date.now();
    await page.evaluate((n) => window.shoot(n), s);
    const buf = await page.evaluate(() => document.getElementById('c').toDataURL('image/png'));
    fs.writeFileSync(path.join(out, s + '.png'), Buffer.from(buf.split(',')[1], 'base64'));
    console.log(s, ((Date.now() - t) / 1000).toFixed(1) + 's');
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
