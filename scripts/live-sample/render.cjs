// node scripts/live-sample/render.cjs <out dir> <football[:offense play:defense call]|basketball> [seed] [fps] [most frames]
// Plays one stretch with the live engine and records it with box players as an mp4.
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const esbuild = require(require.resolve('esbuild', { paths: [path.join(__dirname, '../../node_modules/.pnpm/esbuild@0.27.3/node_modules')] }));

(async () => {
  const out = path.resolve(process.argv[2] || 'live-out');
  const sport = process.argv[3] || 'football';
  const seed = process.argv[4] || 'sample';
  const fps = Number(process.argv[5] || 30);
  const most = Number(process.argv[6] || Infinity);
  const name = sport.split(':')[0];
  const frames = path.join(out, name + '-frames');
  fs.rmSync(frames, { recursive: true, force: true });
  fs.mkdirSync(frames, { recursive: true });
  const res = await esbuild.build({
    entryPoints: [path.join(__dirname, 'main.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    loader: { '.json': 'json' },
    nodePaths: [path.join(__dirname, '../../node_modules')],
  });
  const html = `<!doctype html><html><head><style>html,body{margin:0;background:#000;overflow:hidden}canvas{display:block}</style></head><body><canvas id="c"></canvas><script>${res.outputFiles[0].text}</script></body></html>`;
  const file = path.join(out, name + '.html');
  fs.writeFileSync(file, html);
  const W = 1280, H = 720;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('page:', m.text()));
  await page.goto('file://' + file);
  const n = await page.evaluate(([s, seed, w, h]) => window.setup(s, seed, w, h), [sport, seed, W, H]);
  console.log(sport, 'ticks', n, await page.evaluate(() => window.summary()).then((t) => t.slice(0, 400)));
  const step = Math.round(60 / fps);
  let k = 0;
  for (let i = 0; i < n && k < most; i += step) {
    // read the canvas in the same task as the render, before the browser clears it
    const buf = await page.evaluate((i) => {
      window.frameAt(i);
      return document.getElementById('c').toDataURL('image/jpeg', 0.9);
    }, i);
    fs.writeFileSync(path.join(frames, String(k++).padStart(5, '0') + '.jpg'), Buffer.from(buf.split(',')[1], 'base64'));
  }
  await browser.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(frames, '%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', path.join(out, name + '.mp4')]);
  console.log('wrote', path.join(out, name + '.mp4'), k, 'frames');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
