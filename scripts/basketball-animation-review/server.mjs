import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const here = path.dirname(fileURLToPath(import.meta.url)),
  repo = path.resolve(here, '../..');
const require = createRequire(import.meta.url),
  three = path.resolve(path.dirname(require.resolve('three')), '..');
const roots = {
  assets: path.join(repo, 'public/assets/players'),
  three: three,
  docs: path.join(repo, 'docs'),
  staged: path.join(repo, 'scripts/staged-sequence-review'),
};
const mime = {
  '.html': 'text/html',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
};
http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost'),
      parts = decodeURIComponent(url.pathname).split('/').filter(Boolean),
      prefix = parts.shift();
    const root = roots[prefix] || here;
    const relative = roots[prefix] ? parts.join('/') : prefix || 'viewer.html';
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end(file);
      return;
    }
    res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(file).pipe(res);
  })
  .listen(18880, '127.0.0.1', () => console.log('Basketball review at http://127.0.0.1:18880'));
